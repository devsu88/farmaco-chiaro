"""Controllo deterministico di doppioni di principio attivo e interazioni AIFA.

Confronta da 2 a 6 fogli illustrativi del catalogo senza chiamate LLM:
1. Rileva principi attivi condivisi (normalizzando sali e idrati) per prevenire
   duplicazioni involontarie (es. Tachipirina + Efferalgan o Tachidol).
2. Incrocia i blocchi ``non_prenda`` e ``altri_medicinali`` dei rispettivi fogli
   per principio attivo, classe farmacologica ATC e nome commerciale, citando
   sempre sottostringhe esatte verificabili nel foglio originale.

Non diagnostica, non consiglia modifiche terapeutiche e non dichiara mai una
combinazione "sicura" o "senza rischi" in assenza di menzioni.
"""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from typing import Any

from app import farmaci
from app.farmaci import Farmaco
from app.schemas import DEFAULT_DISCLAIMER
from services.retrieval import blocchi_per_farmaco
from services.scenari import _estratto_ancorato, _trova_ancora

# Suffissi comuni di sali, idrati ed estratti rimossi in coda durante il
# confronto tra principi attivi (solo se resta una molecola di almeno 4 char).
_SUFFISSI_SALE: tuple[str, ...] = (
    "CON SODIO CARBONATO STERILE",
    "SALE DI LISINA",
    "SALE DI ARGININA",
    "SALE SODICO",
    "SALE POTASSICO",
    "ESTRATTO SECCO",
    "DICLORIDRATO",
    "CLORIDRATO",
    "PENTAIDRATO",
    "MONOIDRATO",
    "TRIIDRATO",
    "DIIDRATO",
    "EMIDRATO",
    "ANIDRO",
    "DISODICO",
    "SODICO",
    "POTASSICO",
    "CALCICO",
    "BISOLFATO",
    "SOLFATO",
    "FOSFATO",
    "MALEATO",
    "FUMARATO",
    "TARTRATO",
    "MESILATO",
    "BESILATO",
    "ACETATO",
    "CITRATO",
    "PROPIONATO",
    "XINAFOATO",
    "VALERATO",
    "SUCCINATO",
    "LATTATO",
)

# Sinonimi italiani frequenti nei fogli illustrativi per specifici principi attivi.
_SINONIMI_PA: dict[str, tuple[str, ...]] = {
    "IPERICO": ("erba di san giovanni", "hypericum"),
    "ACIDO ACETILSALICILICO": ("acido acetilsalicilico", "aspirina", "salicilati"),
    "NITROGLICERINA": ("nitroglicerina", "gliceril trinitrato"),
    "PARACETAMOLO": ("paracetamolo",),
    "IBUPROFENE": ("ibuprofene",),
    "WARFARIN": ("warfarin", "anticoagulanti orali"),
    "ENOXAPARINA": ("enoxaparina", "eparina", "eparine"),
}

# Mappa curata prefisso ATC -> (etichetta classe, termini usati nei fogli AIFA).
# Ordinata dal prefisso più lungo al più corto al momento del lookup.
ATC_CLASSI_TERMINI: dict[str, tuple[str, tuple[str, ...]]] = {
    "C01DA": (
        "nitrati",
        ("nitrato organico", "nitrati organici", "nitrati", "nitrato", "donatori di ossido di azoto"),
    ),
    "G04BE": (
        "inibitori della PDE5",
        ("inibitori della pde5", "inibitori della fosfodiesterasi", "sildenafil", "tadalafil", "vardenafil"),
    ),
    "B01AA": (
        "anticoagulanti orali",
        ("anticoagulanti orali", "anticoagulanti", "anticoagulante", "fluidificanti del sangue", "warfarin"),
    ),
    "B01AB": (
        "anticoagulanti (eparine)",
        ("eparina", "eparine", "anticoagulanti", "anticoagulante", "fluidificanti del sangue"),
    ),
    "B01AE": (
        "anticoagulanti",
        ("anticoagulanti", "anticoagulante", "fluidificanti del sangue"),
    ),
    "B01AF": (
        "anticoagulanti orali",
        ("anticoagulanti orali", "anticoagulanti", "anticoagulante", "fluidificanti del sangue"),
    ),
    "B01AC": (
        "antiaggreganti piastrinici",
        ("antiaggreganti piastrinici", "antiaggreganti", "antiaggregante", "fluidificanti del sangue"),
    ),
    "N02BA": (
        "salicilati / FANS",
        ("salicilati", "fans", "antinfiammatori non steroidei", "farmaci antinfiammatori"),
    ),
    "M01A": (
        "FANS (antinfiammatori non steroidei)",
        ("fans", "antinfiammatori non steroidei", "farmaci antinfiammatori"),
    ),
    "C09AA": (
        "ACE-inibitori",
        ("ace-inibitori", "ace inibitori", "inibitori dell'ace", "inibitori dell’ace", "antipertensivi"),
    ),
    "C09BA": (
        "ACE-inibitori e diuretici",
        ("ace-inibitori", "ace inibitori", "diuretici", "diuretico", "antipertensivi"),
    ),
    "C09CA": (
        "sartani",
        ("sartani", "antagonisti del recettore dell'angiotensina", "bloccanti del recettore dell'angiotensina", "antipertensivi"),
    ),
    "C09DA": (
        "sartani e diuretici",
        ("sartani", "antagonisti del recettore dell'angiotensina", "diuretici", "diuretico", "antipertensivi"),
    ),
    "C03": (
        "diuretici",
        ("diuretici", "diuretico", "tiazidici"),
    ),
    "N05BA": (
        "benzodiazepine / sedativi",
        ("benzodiazepine", "benzodiazepina", "sedativi", "ansiolitici"),
    ),
    "N05CD": (
        "benzodiazepine / ipnotici",
        ("benzodiazepine", "benzodiazepina", "sedativi", "ipnotici", "sonniferi"),
    ),
    "N02A": (
        "oppioidi",
        ("oppioidi", "oppiacei", "analgesici oppioidi", "analgesici narcotici"),
    ),
    "H02AB": (
        "corticosteroidi",
        ("corticosteroidi", "cortisone", "cortisonici", "steroidi"),
    ),
    "N06A": (
        "antidepressivi",
        ("antidepressivi", "ssri", "inibitori selettivi della ricaptazione della serotonina", "imao"),
    ),
    "A10B": (
        "antidiabetici orali",
        ("antidiabetici", "ipoglicemizzanti", "sulfaniluree"),
    ),
    "A10A": (
        "insulina / antidiabetici",
        ("insulina", "antidiabetici", "ipoglicemizzanti"),
    ),
    "J01F": (
        "antibiotici macrolidi",
        ("macrolidi", "eritromicina", "claritromicina", "azitromicina"),
    ),
    "J02A": (
        "antimicotici",
        ("antimicotici", "antifungini", "ketoconazolo", "itraconazolo", "fluconazolo"),
    ),
    "N03A": (
        "antiepilettici",
        ("antiepilettici", "anticonvulsivanti"),
    ),
    "C07A": (
        "beta-bloccanti",
        ("beta-bloccanti", "betabloccanti", "antipertensivi"),
    ),
    "C08": (
        "calcio-antagonisti",
        ("calcio-antagonisti", "calcioantagonisti", "bloccanti dei canali del calcio"),
    ),
    "C10AA": (
        "statine",
        ("statine",),
    ),
    "A02BC": (
        "inibitori di pompa protonica",
        ("inibitori della pompa protonica", "inibitori di pompa protonica"),
    ),
    "A02B": (
        "antiacidi / gastroprotettori",
        ("antiacidi", "antiacido"),
    ),
    "A02A": (
        "antiacidi",
        ("antiacidi", "antiacido"),
    ),
    "L04A": (
        "immunosoppressori",
        ("immunosoppressori", "immunosoppressore"),
    ),
    "R06A": (
        "antistaminici",
        ("antistaminici", "antistaminico"),
    ),
    "M03B": (
        "miorilassanti",
        ("miorilassanti", "rilassanti muscolari"),
    ),
    "C01B": (
        "antiaritmici",
        ("antiaritmici", "antiaritmico"),
    ),
    "C01A": (
        "glicosidi cardiaci",
        ("digossina", "glicosidi cardiaci", "digitale"),
    ),
}

_TERMINI_GENERICI = {
    "acido", "acqua", "sodio", "potassio", "calcio", "magnesio", "ferro",
    "vitamina", "crema", "compresse", "capsule", "sciroppo", "gocce", "spray",
    "soluzione", "polvere", "sospensione", "supposte", "gel", "cerotto",
    "collirio", "vaccino", "elettrolitica", "bambini", "adulti", "lattanti",
    "neonati", "cloruro", "bicarbonato", "idrossido", "carbonato",
}

_RE_USO_CONCOMITANTE = re.compile(
    r"\b(sta\s+assumendo|sta\s+prendendo|sta\s+usando|assume|prende|usa|"
    r"in\s+combinazione|contemporaneamente|insieme|assieme|associazione|"
    r"trattamento\s+con|terapia\s+con|concomitante|non\s+assuma|non\s+prenda)\b",
    re.IGNORECASE,
)

_RE_ALLERGIA = re.compile(
    r"\b(allergic\w*|allergia|ipersensibil\w*)\b",
    re.IGNORECASE,
)

_RE_DIVIETO_FORTE = re.compile(
    r"\b(non\s+assuma|non\s+prenda|non\s+usi|non\s+deve\s+(?:essere\s+assunt\w*|assumere|prendere|usare)|"
    r"controindicat\w*|mai\s+insieme|eviti\s+di\s+assumere|vietat\w*)\b",
    re.IGNORECASE,
)


def _strip_accents(testo: str) -> str:
    norm = unicodedata.normalize("NFKD", testo)
    return "".join(ch for ch in norm if not unicodedata.combining(ch))


def normalizza_principio_attivo(valore: str) -> str:
    """Normalizza un principio attivo rimuovendo accenti e suffissi di sale/idrato."""
    pulito = _strip_accents(valore).upper()
    pulito = re.sub(r"\s+", " ", pulito).strip(" ,;.")
    if not pulito:
        return ""

    cambiato = True
    while cambiato:
        cambiato = False
        for suffisso in _SUFFISSI_SALE:
            if pulito.endswith(f" {suffisso}"):
                candidato = pulito[: -(len(suffisso) + 1)].strip(" ,;.")
                if len(candidato) >= 4:
                    pulito = candidato
                    cambiato = True
                    break
    return pulito


def _principi_normalizzati(farmaco: Farmaco) -> list[tuple[str, str]]:
    """Restituisce coppie (chiave_normalizzata, etichetta_leggibile) uniche per farmaco."""
    grezzi = list(farmaco.principi_attivi)
    if not grezzi and farmaco.principio_attivo:
        grezzi = [p.strip() for p in re.split(r"[,;]", farmaco.principio_attivo) if p.strip()]

    visti: dict[str, str] = {}
    for voce in grezzi:
        chiave = normalizza_principio_attivo(voce)
        if not chiave or chiave in visti:
            continue
        etichetta = chiave.capitalize()
        visti[chiave] = etichetta
    return list(visti.items())


def _termini_target(farmaco: Farmaco) -> list[tuple[str, str]]:
    """Costruisce coppie (termine_da_cercare, descrizione_motivo) per un farmaco."""
    candidati: list[tuple[str, str]] = []
    visti: set[str] = set()

    def aggiungi(termine: str, motivo: str) -> None:
        t = " ".join(termine.strip().lower().split())
        if len(t) < 4 or t in _TERMINI_GENERICI or t in visti:
            return
        visti.add(t)
        candidati.append((t, motivo))

    # 1. Principi attivi normalizzati + sinonimi noti.
    for chiave, etichetta in _principi_normalizzati(farmaco):
        aggiungi(chiave.lower(), f"principio attivo ({etichetta})")
        for sinonimo in _SINONIMI_PA.get(chiave, ()):
            aggiungi(sinonimo, f"principio attivo ({etichetta})")

    # 2. Classi farmacologiche ATC (dal prefisso più specifico al più generico).
    atc = (farmaco.atc or "").strip().upper()
    if atc:
        for lunghezza in (5, 4, 3):
            prefisso = atc[:lunghezza]
            if prefisso in ATC_CLASSI_TERMINI:
                classe_nome, termini = ATC_CLASSI_TERMINI[prefisso]
                for termine in termini:
                    aggiungi(termine, f"classe {classe_nome}")

    # 3. Nome commerciale distinto (primo token >= 5 char, non generico).
    primo_token = re.sub(r"[^A-Za-zÀ-ÿ]", "", (farmaco.nome.split() or [""])[0]).lower()
    if len(primo_token) >= 5 and primo_token not in _TERMINI_GENERICI:
        aggiungi(primo_token, f"medicinale ({farmaco.nome})")

    return candidati


def _estrai_voce_elenco(testo: str, ancora: str, max_caratteri: int = 650) -> str | None:
    """Se il primo riscontro dell'ancora cade dentro una voce di elenco a punti, estrae l'intera voce."""
    voci = [v.strip() for v in re.split(r"\n+(?=\s*[-•*]\s+)", testo) if v.strip()]
    if len(voci) < 2:
        return None
    for voce in voci:
        if not _trova_ancora(voce, [ancora]):
            continue
        if voce.lstrip().startswith(("-", "•", "*")) and len(voce) <= max_caratteri:
            return voce
        return None
    return None


def _estrai_citazione_blocco(blocco: dict[str, Any], ancora: str, max_caratteri: int = 450) -> dict[str, Any]:
    voce_elenco = _estrai_voce_elenco(blocco["testo"], ancora, max_caratteri=max(max_caratteri, 650))
    estratto = (
        voce_elenco
        if voce_elenco is not None
        else _estratto_ancorato(blocco["testo"], [ancora], max_caratteri=max_caratteri)
    )
    return {
        "blocco_id": blocco["blocco_id"],
        "documento": blocco["documento"],
        "sezione": blocco["sezione"],
        "paragrafo": blocco["paragrafo"],
        "testo_evidenziato": estratto,
        "verificata": True,
    }


def _cerca_in_non_prenda(
    blocco: dict[str, Any],
    termini: list[tuple[str, str]],
    propri_pa: set[str],
) -> tuple[str, str, dict[str, Any]] | None:
    """Cerca controindicazioni concomitanti in ``non_prenda``, escludendo righe di allergia."""
    testo = blocco.get("testo") or ""
    if not testo.strip():
        return None

    segmenti = [s.strip() for s in re.split(r"\n\s*\n|\n(?=\s*[-•*])", testo) if s.strip()]
    for termine, motivo in termini:
        if normalizza_principio_attivo(termine) in propri_pa:
            continue
        for segmento in segmenti:
            if not _trova_ancora(segmento, [termine]):
                continue
            ha_concomitante = bool(_RE_USO_CONCOMITANTE.search(segmento))
            if not ha_concomitante:
                continue
            if _RE_ALLERGIA.search(segmento) and "sta assumendo" not in segmento.lower() and "sta prendendo" not in segmento.lower():
                continue
            fonte = _estrai_citazione_blocco(blocco, termine)
            return termine, motivo, fonte
    return None


def _cerca_in_altri_medicinali(
    blocco: dict[str, Any],
    termini: list[tuple[str, str]],
) -> tuple[str, str, dict[str, Any]] | None:
    testo = blocco.get("testo") or ""
    if not testo.strip():
        return None
    for termine, motivo in termini:
        if _trova_ancora(testo, [termine]):
            fonte = _estrai_citazione_blocco(blocco, termine)
            return termine, motivo, fonte
    return None


def controlla_interazioni(farmaco_ids: list[str]) -> dict[str, Any]:
    """Controlla doppioni di principio attivo e menzioni incrociate nei fogli AIFA."""
    ids_unici: list[str] = []
    visti_ids: set[str] = set()
    for fid in farmaco_ids:
        pulito = fid.strip()
        if pulito and pulito not in visti_ids:
            visti_ids.add(pulito)
            ids_unici.append(pulito)

    if len(ids_unici) < 2:
        raise ValueError("Seleziona almeno due medicinali distinti da confrontare.")
    if len(ids_unici) > 6:
        raise ValueError("Puoi confrontare al massimo 6 medicinali per volta.")

    selezionati = [farmaci.require(fid) for fid in ids_unici]
    blocchi_map = {f.id: blocchi_per_farmaco(f.id) for f in selezionati}
    pa_per_farmaco = {f.id: _principi_normalizzati(f) for f in selezionati}
    pa_keys_per_farmaco = {f.id: {k for k, _ in pa_per_farmaco[f.id]} for f in selezionati}

    # 1. Rilevamento doppioni di principio attivo.
    per_pa: dict[str, list[Farmaco]] = defaultdict(list)
    etichette_pa: dict[str, str] = {}
    for f in selezionati:
        for chiave, etichetta in pa_per_farmaco[f.id]:
            per_pa[chiave].append(f)
            etichette_pa.setdefault(chiave, etichetta)

    doppioni: list[dict[str, Any]] = []
    for chiave, gruppo in per_pa.items():
        if len(gruppo) < 2:
            continue
        etichetta = etichette_pa[chiave]
        stessa_specialita = len({f.drug_id for f in gruppo if f.drug_id}) == 1 and all(
            f.drug_id for f in gruppo
        )
        fonti_doppione: list[dict[str, Any]] = []
        termini_pa = [chiave.lower(), *_SINONIMI_PA.get(chiave, ())]
        for f in gruppo:
            for blocco in blocchi_map[f.id]:
                if blocco.get("sottosezione_key") != "altri_medicinali":
                    continue
                trovata = _trova_ancora(blocco.get("testo", ""), termini_pa)
                if trovata:
                    fonte = _estrai_citazione_blocco(blocco, trovata[2])
                    fonti_doppione.append(fonte)
                    break

        if stessa_specialita:
            messaggio = (
                f"Ha selezionato più formulazioni dello stesso medicinale contenenti {etichetta}. "
                "Prenderle insieme può far superare la dose massima giornaliera: "
                "chieda al medico o al farmacista quale formulazione utilizzare."
            )
        else:
            messaggio = (
                f"Più medicinali selezionati contengono lo stesso principio attivo ({etichetta}). "
                "Assumerli insieme può far superare la dose massima giornaliera: "
                "non modifichi né sospenda la terapia da solo e chieda subito conferma al medico o al farmacista."
            )

        doppioni.append(
            {
                "principio_attivo": etichetta,
                "farmaci_coinvolti": [{"id": f.id, "nome": f.nome} for f in gruppo],
                "stessa_specialita": stessa_specialita,
                "gravita": "alta",
                "messaggio": messaggio,
                "fonti": fonti_doppione,
            }
        )

    # 2. Incrocio fogli illustrativi AIFA (non_prenda + altri_medicinali) per ogni coppia (A, B).
    interazioni: list[dict[str, Any]] = []
    chiavi_interazioni: set[tuple[str, str, str]] = set()
    for f_fonte in selezionati:
        blocchi_fonte = blocchi_map[f_fonte.id]
        blocchi_non_prenda = [b for b in blocchi_fonte if b.get("sottosezione_key") == "non_prenda"]
        blocchi_altri = [b for b in blocchi_fonte if b.get("sottosezione_key") == "altri_medicinali"]
        propri_pa = pa_keys_per_farmaco[f_fonte.id]

        for f_altro in selezionati:
            if f_fonte.id == f_altro.id:
                continue
            # Evita auto-interazioni tra due formulazioni della stessa specialità (già coperte da doppioni).
            if f_fonte.drug_id and f_fonte.drug_id == f_altro.drug_id:
                continue

            termini_altro = _termini_target(f_altro)
            trovata_coppia = False

            # 2a. Controindicazione concomitante in non_prenda.
            for blocco in blocchi_non_prenda:
                match_np = _cerca_in_non_prenda(blocco, termini_altro, propri_pa)
                if match_np is None:
                    continue
                _, motivo, fonte = match_np
                dedup_key = (f_fonte.id, f_altro.id, blocco["blocco_id"])
                if dedup_key in chiavi_interazioni:
                    continue
                chiavi_interazioni.add(dedup_key)
                interazioni.append(
                    {
                        "farmaco_fonte_id": f_fonte.id,
                        "farmaco_fonte_nome": f_fonte.nome,
                        "farmaco_altro_id": f_altro.id,
                        "farmaco_altro_nome": f_altro.nome,
                        "gravita": "alta",
                        "tipo": "controindicazione",
                        "motivo": f"Possibile controindicazione con {motivo}",
                        "estratto": fonte["testo_evidenziato"],
                        "fonte": fonte,
                    }
                )
                trovata_coppia = True
                break

            if trovata_coppia:
                continue

            # 2b. Menzioni in altri_medicinali (escludendo i principi attivi già
            # condivisi con f_fonte, già segnalati nella sezione doppioni).
            termini_non_condivisi = [
                (termine, motivo)
                for termine, motivo in termini_altro
                if normalizza_principio_attivo(termine) not in propri_pa
            ]
            for blocco in blocchi_altri:
                if not termini_non_condivisi:
                    break
                match_am = _cerca_in_altri_medicinali(blocco, termini_non_condivisi)
                if match_am is None:
                    continue
                _, motivo, fonte = match_am
                dedup_key = (f_fonte.id, f_altro.id, blocco["blocco_id"])
                if dedup_key in chiavi_interazioni:
                    continue
                chiavi_interazioni.add(dedup_key)
                estratto = fonte["testo_evidenziato"]
                gravita = "alta" if _RE_DIVIETO_FORTE.search(estratto) else "attenzione"
                interazioni.append(
                    {
                        "farmaco_fonte_id": f_fonte.id,
                        "farmaco_fonte_nome": f_fonte.nome,
                        "farmaco_altro_id": f_altro.id,
                        "farmaco_altro_nome": f_altro.nome,
                        "gravita": gravita,
                        "tipo": "interazione_foglio",
                        "motivo": f"Il foglio cita {motivo}",
                        "estratto": estratto,
                        "fonte": fonte,
                    }
                )
                break

    interazioni.sort(
        key=lambda item: (
            0 if item["gravita"] == "alta" else 1,
            0 if item["tipo"] == "controindicazione" else 1,
            item["farmaco_fonte_nome"].lower(),
        )
    )

    if doppioni or any(item["gravita"] == "alta" for item in interazioni):
        stato = "segnalazioni_alte"
        sintesi = (
            "Sono emerse segnalazioni importanti nei fogli illustrativi selezionati "
            "(stesso principio attivo o possibile controindicazione)."
        )
        azione = (
            "Non inizi, non modifichi e non sospenda alcun medicinale di propria iniziativa. "
            "Mostri questo elenco al medico o al farmacista prima di assumere questi farmaci insieme."
        )
    elif interazioni:
        stato = "attenzione"
        sintesi = (
            "I fogli illustrativi riportano precauzioni o possibili interazioni tra i medicinali selezionati."
        )
        azione = (
            "Chieda conferma al medico o al farmacista prima di assumere questi medicinali insieme "
            "e non modifichi la terapia senza indicazione medica."
        )
    else:
        stato = "nessuna_menzione_trovata"
        sintesi = (
            "Nei fogli illustrativi analizzati non risultano principi attivi duplicati né menzioni "
            "esplicite tra i medicinali selezionati."
        )
        azione = (
            "L'assenza di menzioni nei fogli analizzati non garantisce che non esistano interazioni "
            "(possono dipendere da dosi, altri farmaci, integratori o condizioni personali). "
            "Chieda sempre conferma al medico o al farmacista prima di assumerli insieme."
        )

    return {
        "farmaci": [
            {
                "id": f.id,
                "nome": f.nome,
                "principio_attivo": f.principio_attivo,
                "atc": f.atc,
            }
            for f in selezionati
        ],
        "stato": stato,
        "sintesi": sintesi,
        "azione": azione,
        "doppioni": doppioni,
        "interazioni": interazioni,
        "disclaimer": DEFAULT_DISCLAIMER,
    }
