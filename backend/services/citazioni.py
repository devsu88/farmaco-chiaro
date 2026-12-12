"""Validazione e affinamento delle citazioni prodotte dal modello."""
from __future__ import annotations

import re
from functools import lru_cache
from typing import Any

PAROLE_VUOTE = {
    "della", "delle", "dello", "degli", "questo", "questa", "quello",
    "quella", "sono", "essere", "avere", "anche", "come", "perché", "perche",
    "medicinale", "farmaco", "foglio", "illustrativo", "informazione",
}


def _parole(testo: str) -> set[str]:
    return {
        parola
        for parola in re.findall(r"[a-zA-ZÀ-ÿ]{4,}", testo.lower())
        if parola not in PAROLE_VUOTE
    }


def _bigrammi(testo: str) -> set[tuple[str, str]]:
    parole = [
        parola
        for parola in re.findall(r"[a-zA-ZÀ-ÿ]{4,}", testo.lower())
        if parola not in PAROLE_VUOTE
    ]
    return set(zip(parole, parole[1:], strict=False))


BULLET_RE = re.compile(r"^[-•−]\s+")


def _is_bullet(frase: str) -> bool:
    return bool(BULLET_RE.match(frase.lstrip()))


def _is_list_lead_in(frase: str) -> bool:
    return frase.rstrip().endswith(":")


def _frasi_con_offset(testo: str) -> list[tuple[int, int, str]]:
    """Divide in frasi/voci mantenendo gli offset esatti nel testo originale.

    Non spezza a ogni newline: le righe dei PDF sono spesso andate a capo a
    metà frase. Spezza su punteggiatura e sull'inizio di una nuova voce puntata.
    """
    parti = re.split(r"(?<=[.!?])\s+|\n(?=\s*[-•−]\s*)", testo)
    frasi: list[tuple[int, int, str]] = []
    cursore = 0
    for parte in parti:
        stripped = parte.strip()
        if not stripped:
            continue
        inizio = testo.find(parte, cursore)
        if inizio == -1:
            inizio = testo.find(parte)
        if inizio == -1:
            continue
        fine = inizio + len(parte)
        cursore = fine
        if len(stripped) >= 8 or (_is_bullet(stripped) and len(stripped) >= 3):
            frasi.append((inizio, fine, stripped))
    return frasi


def _estendi_elenco_sicuro(
    testo: str,
    frasi: list[tuple[int, int, str]],
    start_idx: int,
    end_idx: int,
    max_caratteri: int,
    includi_sorelle: bool = False,
) -> tuple[int, int]:
    """Espande una finestra perché non lasci mai un lead-in ':' orfano o un elenco spezzato."""
    if start_idx >= end_idx or not frasi:
        return start_idx, end_idx

    # 1. Se partiamo da una voce puntata, risali alle voci sorelle precedenti (se richiesto)
    #    e includi l'eventuale frase introduttiva (':') subito prima dell'elenco.
    if _is_bullet(frasi[start_idx][2]):
        if includi_sorelle:
            while start_idx > 0 and _is_bullet(frasi[start_idx - 1][2]):
                if frasi[end_idx - 1][1] - frasi[start_idx - 1][0] > max_caratteri:
                    break
                start_idx -= 1
        if start_idx > 0 and _is_list_lead_in(frasi[start_idx - 1][2]):
            if frasi[end_idx - 1][1] - frasi[start_idx - 1][0] <= max_caratteri:
                start_idx -= 1

    # 2. Espandi in avanti se l'ultima frase è un lead-in ':' oppure una voce puntata
    #    che continua con frasi dello stesso punto o voci sorelle dell'elenco.
    ha_lead_in = any(_is_list_lead_in(frasi[i][2]) for i in range(start_idx, end_idx))
    in_elenco = any(_is_bullet(frasi[i][2]) for i in range(start_idx, end_idx))

    while end_idx < len(frasi):
        ultima = frasi[end_idx - 1][2].rstrip()
        prossima = frasi[end_idx][2]
        sep = testo[frasi[end_idx - 1][1] : frasi[end_idx][0]]
        lunghezza_nuova = frasi[end_idx][1] - frasi[start_idx][0]

        if _is_list_lead_in(ultima):
            limite_lead = max(max_caratteri, 1400) if end_idx - start_idx == 1 else max_caratteri
            if lunghezza_nuova <= limite_lead:
                end_idx += 1
                ha_lead_in = True
                if _is_bullet(prossima):
                    in_elenco = True
                continue
            break

        if in_elenco and _is_bullet(prossima):
            deve_includere = includi_sorelle or ha_lead_in or ultima.endswith(";")
            if deve_includere and lunghezza_nuova <= max_caratteri:
                end_idx += 1
                if _is_list_lead_in(prossima):
                    ha_lead_in = True
                continue
            break

        # Frase di continuazione sullo stesso paragrafo di una voce puntata (senza doppio a-capo).
        if in_elenco and "\n\n" not in sep and not _is_list_lead_in(prossima):
            if lunghezza_nuova <= max_caratteri:
                end_idx += 1
                continue
            break

        break

    # 3. Mai terminare con un lead-in ':' orfano quando esistono già frasi complete prima.
    while end_idx - start_idx > 1 and _is_list_lead_in(frasi[end_idx - 1][2]):
        end_idx -= 1

    return start_idx, end_idx


def elenco_prosegue(testo_blocco: str, estratto: str) -> bool:
    """True se nel blocco originale l'estratto è seguito da altre voci dello stesso elenco."""
    estratto_pulito = (estratto or "").strip()
    if not estratto_pulito:
        return False
    pos = testo_blocco.find(estratto_pulito)
    if pos == -1:
        return False
    resto = testo_blocco[pos + len(estratto_pulito) :].lstrip()
    if not resto:
        return False
    if estratto_pulito.endswith((";", ":")):
        return True
    return _is_bullet(estratto_pulito.splitlines()[-1]) and _is_bullet(resto)


def affina_span(
    testo_blocco: str,
    span: str,
    query: str = "",
    risposta: str = "",
    max_caratteri: int = 500,
) -> str:
    """Restringe uno span troppo lungo alla frase più pertinente.

    Il modello a volte restituisce l'intero blocco. Per evidenziare in modo
    preciso scegliamo la frase con più parole in comune con domanda e risposta,
    includendo la frase precedente/successiva solo se resta breve.
    """
    span = (span or "").strip()
    if not span:
        return span
    if len(span) <= 300 and span != testo_blocco.strip():
        return span

    # Espandiamo la query con i sinonimi clinici (denti -> dentali) per
    # scegliere la frase giusta anche quando il foglio usa un termine diverso.
    from services.retrieval import espandi_sinonimi

    query_estesa = espandi_sinonimi(query) if query else query
    parole_query = _parole(query_estesa)
    parole_risposta = _parole(risposta)
    parole_contesto = parole_query | parole_risposta
    frasi = _frasi_con_offset(testo_blocco)
    if not frasi:
        return span[:max_caratteri]

    def punteggio_frase(item: tuple[int, int, str]) -> int:
        parole_frase = _parole(item[2])
        # La pertinenza alla domanda pesa più delle parole comuni alla risposta.
        return 3 * len(parole_query & parole_frase) + len(
            parole_risposta & parole_frase
        )

    migliori = sorted(frasi, key=punteggio_frase, reverse=True)
    if not migliori:
        return span[:max_caratteri]

    inizio, fine, _ = migliori[0]
    indice = frasi.index(migliori[0])

    # Aggiungi una frase adiacente solo se condivide parole con domanda/risposta
    # e il risultato resta breve. Così "prescritto soltanto per lei" e "non lo
    # dia ad altre persone" possono restare nella stessa citazione.
    for vicino in (indice - 1, indice + 1):
        if 0 <= vicino < len(frasi):
            v_inizio, v_fine, v_testo = frasi[vicino]
            condivide = bool(_parole(v_testo) & parole_contesto)
            nuovo_inizio = min(inizio, v_inizio)
            nuovo_fine = max(fine, v_fine)
            if condivide and nuovo_fine - nuovo_inizio <= max_caratteri:
                inizio, fine = nuovo_inizio, nuovo_fine

    raffinato = testo_blocco[inizio:fine].strip()
    return raffinato or span[:max_caratteri]


DOSE_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*"
    r"(?:mg|ml|g|mcg|µg|ui|ore|ora|giorno|compresse?|capsule|gocce|supposte|bustine)\b",
    re.IGNORECASE,
)


def finestra_ancorata(
    testo: str,
    ancore: tuple[str, ...] | list[str],
    max_frasi: int = 3,
    max_caratteri: int = 550,
    preserva_elenchi: bool = True,
) -> str:
    """Prima finestra che contiene davvero un'indicazione, non solo il titolo."""
    frasi = _frasi_con_offset(testo)
    for indice, (inizio, _, frase) in enumerate(frasi):
        if not conta_parole_chiave(frase, ancore):
            continue
        end_idx = indice + 1
        for offset, (_, f_fine, _) in enumerate(frasi[indice + 1 : indice + max_frasi], start=1):
            if f_fine - inizio > max_caratteri:
                break
            end_idx = indice + 1 + offset
        start_idx = indice
        if preserva_elenchi:
            start_idx, end_idx = _estendi_elenco_sicuro(
                testo, frasi, start_idx, end_idx, max_caratteri=max_caratteri
            )
        return testo[frasi[start_idx][0] : frasi[end_idx - 1][1]].strip()
    return ""


def finestra_dose(
    testo: str,
    max_frasi: int = 3,
    max_caratteri: int = 700,
) -> str:
    """Estrae la prima posologia concreta del blocco.

    Contare le parole chiave premia le tabelle pediatriche o le sezioni di
    sovradosaggio; per "Come si prende" serve invece la prima dose reale, che
    di solito è quella generale o dell'adulto.
    """
    contesto = (
        "somministr",
        "assum",
        "prend",
        "dose raccomandata",
        "dose usuale",
        "dose definita",
        "dose in funzione",
        "rispettare la dose",
        "usi la dose",
    )
    escludi = (
        "sovradosagg",
        "dose eccessiva",
        "dimentic",
        "eccipienti",
        "contiene",
        "non usi",
        "non prenda",
        "non deve",
        "non somministri",
        "non assuma",
    )

    frasi = _frasi_con_offset(testo)
    for indice, (inizio, _, frase) in enumerate(frasi):
        basso = frase.lower()
        frase_dose = any(
            chiave in basso
            for chiave in (
                "dose raccomandata",
                "dose usuale",
                "dose definita",
                "dose in funzione",
                "rispettare la dose",
            )
        )
        if not (frase_dose or DOSE_RE.search(frase)):
            continue
        # "1 ml contiene 9,6 mg" è composizione, non posologia.
        if not any(chiave in basso for chiave in contesto):
            continue
        if any(chiave in basso for chiave in escludi):
            continue
        # Consente "non superare" solo se nella stessa frase compare prima una
        # posologia positiva esplicita (es. "Prenda 1 compressa ogni 6 ore, non
        # superare 3 compresse al giorno"), scartando divieti isolati.
        if "non superare" in basso:
            prima = basso.split("non superare", 1)[0]
            if not (DOSE_RE.search(prima) and any(chiave in prima for chiave in contesto)):
                continue
        fine = frasi[indice][1]
        for _, f_fine, _ in frasi[indice + 1 : indice + max_frasi]:
            if f_fine - inizio > max_caratteri:
                break
            fine = f_fine
        return testo[inizio:fine].strip()
    return ""


@lru_cache(maxsize=2048)
def _parola_pattern(parola_lower: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w){re.escape(parola_lower)}(?!\w)")


def _parola_presente(testo_lower: str, parola: str) -> bool:
    """Confronto a parola intera precompilato: "ore" non combacia con "dolore"."""
    return _parola_pattern(parola.lower()).search(testo_lower) is not None


def conta_parole_chiave(testo: str, parole: tuple[str, ...] | list[str]) -> int:
    testo_lower = testo.lower()
    return sum(1 for parola in parole if _parola_presente(testo_lower, parola))


def finestra_frasi(
    testo: str,
    parole_chiave: tuple[str, ...] | list[str] = (),
    max_frasi: int = 4,
    max_caratteri: int = 700,
    preserva_elenchi: bool = False,
    includi_sorelle: bool = False,
) -> str:
    """Sceglie una finestra contigua di frasi, adatta alla lettura guidata.

    La finestra resta una sottostringa esatta del blocco, così può essere
    evidenziata nel foglio originale senza ricostruire il testo. Con
    ``parole_chiave`` privilegia le frasi che contengono i termini richiesti;
    senza parole chiave restituisce la prima finestra breve. Con
    ``preserva_elenchi=True`` garantisce che un lead-in ``:`` non venga mai
    separato dall'elenco puntato che introduce.
    """
    frasi = _frasi_con_offset(testo)
    if not frasi:
        return testo[:max_caratteri].strip()

    parole = [parola.lower() for parola in parole_chiave]

    # Senza parole chiave non ha senso fermarsi alla prima frase: spesso è solo
    # "X contiene Y" e l'indicazione vera arriva subito dopo. Prendiamo la prima
    # finestra di più frasi che resta nel limite.
    if not parole:
        inizio = frasi[0][0]
        end_idx = 1
        for offset, (_, f_fine, _) in enumerate(frasi[1:max_frasi], start=1):
            if f_fine - inizio > max_caratteri:
                break
            end_idx = 1 + offset
        start_idx = 0
        if preserva_elenchi:
            start_idx, end_idx = _estendi_elenco_sicuro(
                testo,
                frasi,
                start_idx,
                end_idx,
                max_caratteri=max_caratteri,
                includi_sorelle=includi_sorelle,
            )
        return testo[frasi[start_idx][0] : frasi[end_idx - 1][1]].strip()

    # Precalcola per ogni frase il set delle parole chiave presenti una sola volta.
    hit_per_frase = [
        {parola for parola in parole if _parola_presente(frase.lower(), parola)}
        for _, _, frase in frasi
    ]

    migliore_range: tuple[int, int] | None = None
    migliore_punteggio = -1
    for inizio_indice in range(len(frasi)):
        inizio = frasi[inizio_indice][0]
        trovate: set[str] = set()
        for numero in range(1, max_frasi + 1):
            fine_indice = inizio_indice + numero
            if fine_indice > len(frasi):
                break
            fine = frasi[fine_indice - 1][1]
            if fine - inizio > max_caratteri:
                break
            trovate |= hit_per_frase[fine_indice - 1]
            punteggio = len(trovate)
            if punteggio > migliore_punteggio:
                migliore_punteggio = punteggio
                migliore_range = (inizio_indice, fine_indice)

    if migliore_range is None:
        return testo[:max_caratteri].strip()

    start_idx, end_idx = migliore_range
    if preserva_elenchi:
        # Scarta eventuali frasi di premessa generica senza parole chiave
        # (es. "Come tutti i medicinali...") prima di espandere l'elenco.
        while (
            start_idx < end_idx - 1
            and not hit_per_frase[start_idx]
            and not _is_list_lead_in(frasi[start_idx][2])
            and not _is_bullet(frasi[start_idx][2])
        ):
            start_idx += 1
        start_idx, end_idx = _estendi_elenco_sicuro(
            testo,
            frasi,
            start_idx,
            end_idx,
            max_caratteri=max_caratteri,
            includi_sorelle=includi_sorelle,
        )

    return testo[frasi[start_idx][0] : frasi[end_idx - 1][1]].strip() or testo[:max_caratteri].strip()


def estrai_estratto(testo: str, query: str, max_caratteri: int = 1800) -> str:
    """Estrae dal blocco il passaggio più pertinente alla domanda.

    I blocchi lunghi (es. "Condizioni a cui prestare attenzione") contengono
    decine di avvertenze. Passare l'intero blocco al modello disperde
    l'informazione utile; passiamo invece la finestra di frasi più pertinente.
    """
    if len(testo) <= max_caratteri:
        return testo

    frasi = _frasi_con_offset(testo)
    if not frasi:
        return testo[:max_caratteri]

    parole_query = _parole(query)
    if not parole_query:
        return testo[:max_caratteri]

    punteggi = [
        (len(parole_query & _parole(frase)), indice)
        for indice, (_, _, frase) in enumerate(frasi)
    ]
    punteggi.sort(reverse=True)
    if not punteggi or punteggi[0][0] == 0:
        return testo[:max_caratteri]

    indice_migliore = punteggi[0][1]
    inizio, fine, _ = frasi[indice_migliore]

    # Allarga la finestra in modo bilanciato (avanti e indietro alternati), così
    # le istruzioni operative che seguono l'avvertenza non vengono tagliate.
    sinistra = indice_migliore - 1
    destra = indice_migliore + 1
    avanzato = True
    while avanzato:
        avanzato = False
        if destra < len(frasi):
            _, f_fine, _ = frasi[destra]
            if f_fine - inizio <= max_caratteri:
                fine = f_fine
                destra += 1
                avanzato = True
        if sinistra >= 0:
            f_inizio, _, _ = frasi[sinistra]
            if fine - f_inizio <= max_caratteri:
                inizio = f_inizio
                sinistra -= 1
                avanzato = True

    return testo[inizio:fine].strip() or testo[:max_caratteri]


def fonte_da_blocco(
    blocco: dict[str, Any],
    query: str = "",
    risposta: str = "",
) -> dict[str, Any]:
    span = affina_span(
        blocco["testo"],
        blocco["testo"],
        query=query,
        risposta=risposta,
    )
    return {
        "blocco_id": blocco.get("blocco_id") or blocco.get("id"),
        "documento": blocco["documento"],
        "sezione": blocco["sezione"],
        "paragrafo": blocco["paragrafo"],
        "testo_evidenziato": span,
        "verificata": True,
    }


def filtra_fonti(fonti: list[dict[str, Any]], risposta: str) -> list[dict[str, Any]]:
    """Tiene solo le fonti che condividono abbastanza contenuto con la risposta.

    Evita di mostrare blocchi del contesto che il modello ha citato solo
    perché presenti, ma che non sostengono davvero la risposta.
    """
    if len(fonti) <= 1:
        return fonti

    parole_risposta = _parole(risposta)
    bigrammi_risposta = _bigrammi(risposta)
    punteggi = [
        (len(parole_risposta & _parole(fonte.get("testo_evidenziato", ""))), fonte)
        for fonte in fonti
    ]
    migliore = max((punteggio for punteggio, _ in punteggi), default=0)
    soglia = max(4, int(migliore * 0.6))

    filtrate = [
        fonte
        for punteggio, fonte in punteggi
        if punteggio >= soglia
        or (
            bigrammi_risposta
            & _bigrammi(fonte.get("testo_evidenziato", ""))
        )
    ]
    return filtrate or fonti[:1]


def arricchisci_fonti(
    fonti: list[dict[str, Any]],
    blocchi: list[dict[str, Any]],
    risposta: str,
    query: str = "",
    max_fonti: int = 3,
) -> list[dict[str, Any]]:
    """Aggiunge fonti dal contesto che sostengono la risposta.

    Il modello a volte cita un solo blocco anche quando la risposta combina
    due informazioni (es. indicazione + regola di condivisione). Aggiungiamo
    i blocchi del contesto con forte sovrapposizione con la risposta.
    """
    if len(fonti) >= max_fonti:
        return fonti

    parole_risposta = _parole(risposta)
    if not parole_risposta:
        return fonti

    id_presenti = {fonte.get("blocco_id") for fonte in fonti}
    punteggi_esistenti = [
        len(parole_risposta & _parole(fonte.get("testo_evidenziato", "")))
        for fonte in fonti
    ]
    migliore_esistente = max(punteggi_esistenti, default=0)

    candidate: list[tuple[int, dict[str, Any], str]] = []
    for blocco in blocchi:
        blocco_id = blocco.get("blocco_id") or blocco.get("id")
        if blocco_id in id_presenti:
            continue
        span = affina_span(
            blocco["testo"],
            blocco["testo"],
            query=query,
            risposta=risposta,
        )
        punteggio = len(parole_risposta & _parole(span))
        candidate.append((punteggio, blocco, span))

    if not candidate:
        return fonti

    migliore = max(punteggio for punteggio, _, _ in candidate)
    # Aggiungiamo solo fonti almeno comparabili a quella già citata oppure che
    # condividono una coppia di parole distintiva con la risposta (es.
    # "infezioni dentali"). Evita blocchi generici con sole parole comuni.
    soglia = max(3, int(migliore_esistente * 0.9))
    bigrammi_risposta = _bigrammi(risposta)
    da_aggiungere = [
        (punteggio, blocco, span)
        for punteggio, blocco, span in candidate
        if punteggio >= max(2, soglia)
        or (bigrammi_risposta & _bigrammi(span))
    ]
    if not da_aggiungere and migliore < soglia:
        return fonti

    da_aggiungere.sort(key=lambda item: item[0], reverse=True)
    for _punteggio, blocco, span in da_aggiungere:
        if len(fonti) >= max_fonti:
            break
        fonti.append(
            {
                "blocco_id": blocco.get("blocco_id") or blocco.get("id"),
                "documento": blocco["documento"],
                "sezione": blocco["sezione"],
                "paragrafo": blocco["paragrafo"],
                "testo_evidenziato": span,
                "verificata": True,
            }
        )
    return fonti


def valida_fonte(
    fonte: dict[str, Any],
    blocchi: list[dict[str, Any]],
    query: str = "",
    risposta: str = "",
) -> dict[str, Any] | None:
    """Restituisce una fonte normalizzata solo se è ancorata a un blocco reale."""
    span = (fonte.get("testo_evidenziato") or "").strip()
    if not span:
        return None

    blocco_id = fonte.get("blocco_id")
    candidati = [
        b
        for b in blocchi
        if blocco_id and (b.get("blocco_id") == blocco_id or b.get("id") == blocco_id)
    ]
    if not candidati:
        candidati = blocchi

    for blocco in candidati:
        testo = blocco.get("testo", "")
        pos = testo.lower().find(span.lower())
        if pos != -1:
            span_originale = testo[pos : pos + len(span)]
            span_raffinato = affina_span(
                testo,
                span_originale,
                query=query,
                risposta=risposta,
            )
            return {
                "blocco_id": blocco.get("blocco_id") or blocco.get("id"),
                "documento": blocco.get("documento", fonte.get("documento", "")),
                "sezione": blocco.get("sezione", fonte.get("sezione", "")),
                "paragrafo": blocco.get("paragrafo", fonte.get("paragrafo", "")),
                "testo_evidenziato": span_raffinato,
                "verificata": True,
            }
    return None
