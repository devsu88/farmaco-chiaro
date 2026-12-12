"""Schemi Pydantic condivisi tra route e servizi."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.config import (
    MAX_CHAT_HISTORY_MESSAGE_CHARS,
    MAX_CHAT_HISTORY_TURNS,
    MAX_CHAT_MESSAGE_CHARS,
    MAX_SIMPLIFY_TEXT_CHARS,
    TTS_MAX_CHARS,
)

DEFAULT_DISCLAIMER = (
    "Le informazioni provengono dal foglio illustrativo AIFA. "
    "Non sostituisce il medico o il farmacista."
)


class FormulazioneItem(BaseModel):
    id: str
    nome: str
    etichetta: str
    corrente: bool = False


class FormulazioniResponse(BaseModel):
    farmaco_id: str
    drug_id: str
    nome: str
    principio_attivo: str
    formulazioni: list[FormulazioneItem] = Field(default_factory=list)


class FarmacoDetail(BaseModel):
    id: str
    nome: str
    principio_attivo: str
    sezioni: dict[str, str]
    formulazioni: list[FormulazioneItem] = Field(default_factory=list)


class SearchResult(BaseModel):
    id: str
    nome: str
    principio_attivo: str
    score: float
    motivo: str
    n_formulazioni: int = 1


class SearchResponse(BaseModel):
    query: str
    risultati: list[SearchResult] = Field(default_factory=list)
    suggerimento: str | None = None


class FonteCitata(BaseModel):
    blocco_id: str | None = None
    documento: str
    sezione: str
    paragrafo: str
    testo_evidenziato: str
    verificata: bool = True


class BloccoDocumento(BaseModel):
    blocco_id: str
    paragrafo: str
    testo: str
    sezione_key: str | None = None
    sottosezione_key: str | None = None


class SezioneDocumento(BaseModel):
    titolo: str
    blocchi: list[BloccoDocumento] = Field(default_factory=list)


class DocumentoResponse(BaseModel):
    farmaco_id: str
    documento: str
    sezioni: list[SezioneDocumento] = Field(default_factory=list)


class SimplifyRequest(BaseModel):
    farmaco_id: str = Field(min_length=1, max_length=64)
    sezione: str = Field(default="tutta", max_length=80)
    testo: str | None = Field(default=None, min_length=1, max_length=MAX_SIMPLIFY_TEXT_CHARS)
    forza: bool = False

    @field_validator("testo")
    @classmethod
    def _testo_non_solo_spazi(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Il testo da semplificare non può essere vuoto")
        return stripped


class EntitaVerificate(BaseModel):
    dosaggi_preservati: bool = False
    note: str = ""


class VoceGlossario(BaseModel):
    termine: str
    spiegazione: str


class SimplifyResponse(BaseModel):
    una_frase: str
    versione_facile: list[str] = Field(default_factory=list)
    glossario: list[VoceGlossario] = Field(default_factory=list)
    domande_farmacista: list[str] = Field(default_factory=list)
    entita_verificate: EntitaVerificate = Field(default_factory=EntitaVerificate)
    errore: str | None = None
    cached: bool = False
    disclaimer: str = DEFAULT_DISCLAIMER


class ChatMessage(BaseModel):
    ruolo: Literal["utente", "assistente"]
    testo: str = Field(max_length=MAX_CHAT_HISTORY_MESSAGE_CHARS)


class TTSRequest(BaseModel):
    testo: str = Field(min_length=1, max_length=TTS_MAX_CHARS)
    voce: str | None = Field(default=None, max_length=64)

    @field_validator("testo")
    @classmethod
    def _testo_tts_non_vuoto(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Il testo da leggere non può essere vuoto")
        return stripped


class ChatRequest(BaseModel):
    farmaco_id: str = Field(min_length=1, max_length=64)
    messaggio: str = Field(min_length=1, max_length=MAX_CHAT_MESSAGE_CHARS)
    storico: list[ChatMessage] = Field(
        default_factory=list, max_length=MAX_CHAT_HISTORY_TURNS
    )
    sessione_id: str | None = Field(default=None, max_length=64)

    @field_validator("messaggio")
    @classmethod
    def _messaggio_non_vuoto(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Il messaggio non può essere vuoto")
        return value


class ChatResponse(BaseModel):
    risposta: str
    fonti: list[FonteCitata] = Field(default_factory=list)
    sessione_id: str
    fallback_usato: bool = False
    red_flag: bool = False
    urgenza: str | None = None
    disclaimer: str = DEFAULT_DISCLAIMER


class SchermataGuida(BaseModel):
    id: str
    titolo: str
    icona: str
    descrizione: str
    testi: list[str] = Field(default_factory=list)
    fonti: list[FonteCitata] = Field(default_factory=list)
    troncato: bool = False


class GuidaResponse(BaseModel):
    farmaco_id: str
    nome: str
    principio_attivo: str
    documento: str
    schermate: list[SchermataGuida] = Field(default_factory=list)
    riepilogo: list[str] = Field(default_factory=list)
    disclaimer: str = DEFAULT_DISCLAIMER


class ScenarioPreview(BaseModel):
    id: str
    titolo: str
    icona: str
    descrizione: str
    urgenza: str


class ScenariResponse(BaseModel):
    scenari: list[ScenarioPreview] = Field(default_factory=list)


class ScenarioRequest(BaseModel):
    farmaco_id: str = Field(min_length=1, max_length=64)


class ScenarioResponse(BaseModel):
    scenario_id: str
    farmaco_id: str
    titolo: str
    risposta: str
    azione: str
    urgenza: str
    trovato: bool
    fonti: list[FonteCitata] = Field(default_factory=list)
    disclaimer: str = DEFAULT_DISCLAIMER


class SchedaResponse(BaseModel):
    farmaco_id: str
    nome: str
    principio_attivo: str
    documento: str
    a_cosa_serve: str
    come_si_prende: str
    cosa_non_fare: str
    quando_medico: str
    dose_dimenticata: str
    dose_dimenticata_trovata: bool = True
    sezioni_parziali: list[str] = Field(default_factory=list)
    fonti: list[FonteCitata] = Field(default_factory=list)
    disclaimer: str


class FarmacoRiferimento(BaseModel):
    id: str
    nome: str


class FarmacoSintesi(BaseModel):
    id: str
    nome: str
    principio_attivo: str
    atc: str = ""


class InterazioniRequest(BaseModel):
    farmaco_ids: list[str] = Field(min_length=2, max_length=6)

    @field_validator("farmaco_ids")
    @classmethod
    def _valida_ids(cls, value: list[str]) -> list[str]:
        import re

        puliti: list[str] = []
        visti: set[str] = set()
        for item in value:
            fid = item.strip()
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", fid):
                raise ValueError(f"ID farmaco non valido: {item!r}")
            if fid not in visti:
                visti.add(fid)
                puliti.append(fid)
        if len(puliti) < 2:
            raise ValueError("Seleziona almeno due medicinali distinti da confrontare.")
        return puliti


class DoppionePrincipioAttivo(BaseModel):
    principio_attivo: str
    farmaci_coinvolti: list[FarmacoRiferimento] = Field(default_factory=list)
    stessa_specialita: bool = False
    gravita: Literal["alta"] = "alta"
    messaggio: str
    fonti: list[FonteCitata] = Field(default_factory=list)


class InterazioneSegnalata(BaseModel):
    farmaco_fonte_id: str
    farmaco_fonte_nome: str
    farmaco_altro_id: str
    farmaco_altro_nome: str
    gravita: Literal["alta", "attenzione"]
    tipo: Literal["controindicazione", "interazione_foglio"]
    motivo: str
    estratto: str
    fonte: FonteCitata


class InterazioniResponse(BaseModel):
    farmaci: list[FarmacoSintesi] = Field(default_factory=list)
    stato: Literal["segnalazioni_alte", "attenzione", "nessuna_menzione_trovata"]
    sintesi: str
    azione: str
    doppioni: list[DoppionePrincipioAttivo] = Field(default_factory=list)
    interazioni: list[InterazioneSegnalata] = Field(default_factory=list)
    disclaimer: str = DEFAULT_DISCLAIMER
