import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { HighlightSpan } from "../HighlightSpan"
import { EasyText } from "../EasyText"
import { ChatPanel } from "../ChatPanel"
import { SearchBar } from "../SearchBar"
import {
  FormulazioniSwitcher,
  resetFormulazioniEspanso,
} from "../FormulazioniSwitcher"
import { ScenarioWizard } from "../ScenarioWizard"
import { GuidedMode } from "@/app/farmaco/[id]/guida/GuidedMode"
import { ShareCard } from "@/app/scheda/[id]/ShareCard"
import { InterazioniClient } from "@/app/interazioni/InterazioniClient"
import { api, type GuidaResponse, type SchedaResponse } from "@/lib/api"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("qrcode", () => ({
  default: {
    toString: async () => "<svg><rect width='10' height='10'/></svg>",
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  resetFormulazioniEspanso()
  delete document.documentElement.dataset.fcContrast
  delete document.documentElement.dataset.fcFont
})

describe("HighlightSpan", () => {
  it("evidenzia il passaggio anche con newline e spazi multipli differenti", () => {
    const { container } = render(
      <HighlightSpan
        testo={"Non superare\n\nla dose   di 3 grammi al giorno."}
        evidenzia="Non superare la dose di 3 grammi"
      />
    )
    const mark = container.querySelector("mark")
    expect(mark).not.toBeNull()
    expect(mark?.textContent).toContain("3 grammi")
  })
})

describe("EasyText", () => {
  it("mostra l'avviso paziente sui dosaggi ma non espone mai note interne QA", () => {
    render(
      <EasyText
        unaFrase="Serve contro febbre e dolore."
        versioneFacile={["Prendi secondo foglio."]}
        glossario={[]}
        domandeFarmacista={[]}
        dosaggiPreservati={false}
        noteVerifica="Verifica manuale consigliata: dosaggi non riscontrati alla lettera nel testo sorgente (4 ore)."
      />
    )
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(
      "Verifica sempre i dosaggi nel foglio illustrativo originale."
    )
    expect(alert).toHaveTextContent("controlla numeri e intervalli")
    expect(alert).not.toHaveTextContent("Verifica manuale consigliata")
    expect(alert).not.toHaveTextContent("non riscontrati alla lettera")
  })

  it("mostra l'avviso di fallback in caso di errore", () => {
    render(
      <EasyText
        unaFrase=""
        versioneFacile={[]}
        glossario={[]}
        domandeFarmacista={[]}
        errore="Servizio temporaneamente non disponibile"
      />
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Servizio temporaneamente non disponibile"
    )
  })
})

describe("ChatPanel", () => {
  it("preserva lo storico tra chiusura e riapertura e mostra il red-flag 112", async () => {
    vi.spyOn(api, "chatStream").mockResolvedValue({
      risposta: "Chiama subito il 112 o vai al pronto soccorso.",
      fonti: [],
      sessione_id: "sess-1",
      fallback_usato: false,
      red_flag: true,
    })

    const onClose = vi.fn()
    const { rerender } = render(
      <ChatPanel farmacoId="012745_01" isOpen={true} onClose={onClose} />
    )

    const input = screen.getByLabelText("Domanda sul farmaco")
    fireEvent.change(input, { target: { value: "Non riesco a respirare" } })
    fireEvent.click(screen.getByRole("button", { name: "Invia" }))

    await waitFor(() => {
      expect(screen.getByText("Emergenza medica")).toBeInTheDocument()
    })
    expect(screen.getByRole("link", { name: "Chiama il 112" })).toHaveAttribute(
      "href",
      "tel:112"
    )
    expect(
      screen.getByText("Non sostituisce il medico o il farmacista.")
    ).toBeInTheDocument()

    // Chiudi e riapri sullo stesso farmaco: i messaggi devono restare visibili.
    rerender(
      <ChatPanel farmacoId="012745_01" isOpen={false} onClose={onClose} />
    )
    rerender(
      <ChatPanel farmacoId="012745_01" isOpen={true} onClose={onClose} />
    )
    expect(screen.getByText("Non riesco a respirare")).toBeInTheDocument()
    expect(screen.getByText("Emergenza medica")).toBeInTheDocument()

    // Cambio farmaco: lo storico viene azzerato.
    rerender(
      <ChatPanel farmacoId="025669_01" isOpen={true} onClose={onClose} />
    )
    await waitFor(() => {
      expect(screen.queryByText("Non riesco a respirare")).not.toBeInTheDocument()
    })
  })

  it("mostra 4 domande rapide nella chat vuota, streaming progressivo e pulsante Interrompi", async () => {
    let resolveStream!: (value: Awaited<ReturnType<typeof api.chatStream>>) => void
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(api, "chatStream").mockImplementation((_body, callbacks, signal) => {
      capturedSignal = signal
      callbacks?.onStatus?.("Preparo la risposta con le fonti...", "generazione")
      callbacks?.onDelta?.("Tachipirina allevia ")
      callbacks?.onDelta?.("dolore e febbre.")
      return new Promise((resolve) => {
        resolveStream = resolve
      })
    })

    render(<ChatPanel farmacoId="012745_01" isOpen={true} onClose={vi.fn()} />)

    const domandaRapida = screen.getByRole("button", {
      name: "A cosa serve questo farmaco?",
    })
    expect(
      screen.getByRole("button", { name: "Come e quanto devo prenderlo?" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "Quali sono gli effetti indesiderati più comuni?",
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "Posso prenderlo in gravidanza o con altri farmaci?",
      })
    ).toBeInTheDocument()

    fireEvent.click(domandaRapida)

    await waitFor(() => {
      expect(
        screen.getByText("Preparo la risposta con le fonti...")
      ).toBeInTheDocument()
    })
    expect(
      screen.getByText("Tachipirina allevia dolore e febbre.")
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Interrompi" })
    ).toBeInTheDocument()

    resolveStream({
      risposta: "Tachipirina allevia dolore e febbre.",
      fonti: [
        {
          blocco_id: "012745_01_1_00",
          documento: "Foglio illustrativo TACHIPIRINA",
          sezione: "1. Che cos'è Tachipirina",
          paragrafo: "1",
          testo_evidenziato: "alleviando il dolore e riducendo la febbre",
          verificata: true,
        },
      ],
      sessione_id: "sess-stream",
      fallback_usato: false,
    })

    expect(
      await screen.findByRole("button", {
        name: /Vai alla fonte 1: 1\. Che cos'è Tachipirina/i,
      })
    ).toBeInTheDocument()
    expect(capturedSignal?.aborted).toBe(false)
  })

  it("interrompe una richiesta SSE in corso al click su Interrompi", async () => {
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(api, "chatStream").mockImplementation((_body, callbacks, signal) => {
      capturedSignal = signal
      callbacks?.onStatus?.("Cerco nel foglio illustrativo...", "ricerca")
      return new Promise(() => {})
    })

    render(<ChatPanel farmacoId="012745_01" isOpen={true} onClose={vi.fn()} />)
    fireEvent.click(
      screen.getByRole("button", { name: "Come e quanto devo prenderlo?" })
    )

    const btnStop = await screen.findByRole("button", { name: "Interrompi" })
    fireEvent.click(btnStop)

    expect(capturedSignal?.aborted).toBe(true)
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Interrompi" })
      ).not.toBeInTheDocument()
    })
  })
})

describe("SearchBar", () => {
  it("supporta ArrowDown + Enter e passa (id, nome) a onSelect con maxLength 200", async () => {
    vi.spyOn(api, "search").mockResolvedValue({
      query: "tachipirina",
      risultati: [
        {
          id: "012745_01",
          nome: "Tachipirina 1000 mg",
          principio_attivo: "Paracetamolo",
          motivo: "nome",
          score: 10,
          n_formulazioni: 12,
        },
      ],
    })

    const onSelect = vi.fn()
    render(<SearchBar onSelect={onSelect} />)

    const input = screen.getByRole("combobox")
    expect(input).toHaveAttribute("maxLength", "200")

    fireEvent.change(input, { target: { value: "tachipirina" } })

    await waitFor(() => {
      expect(screen.getByRole("listbox")).toBeInTheDocument()
    })
    expect(screen.getByText("12 formulazioni")).toBeInTheDocument()

    fireEvent.keyDown(input, { key: "ArrowDown" })
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "risultato-ricerca-012745_01"
    )

    fireEvent.keyDown(input, { key: "Enter" })
    expect(onSelect).toHaveBeenCalledWith("012745_01", "Tachipirina 1000 mg")
  })

  it("svuota i risultati sotto i 2 caratteri, mostra il suggerimento fuzzy e non ripete il badge formulazioni", async () => {
    const searchSpy = vi.spyOn(api, "search").mockImplementation(async (q) => {
      if (q === "tachipirina") {
        return {
          query: q,
          risultati: [
            {
              id: "012745_03",
              nome: "TACHIPIRINA 500 mg compresse",
              principio_attivo: "PARACETAMOLO",
              motivo: "nome",
              score: 120,
              n_formulazioni: 12,
            },
            {
              id: "012745_01",
              nome: "TACHIPIRINA 1000 mg compresse",
              principio_attivo: "PARACETAMOLO",
              motivo: "nome",
              score: 118,
              n_formulazioni: 12,
            },
          ],
        }
      }
      return {
        query: q,
        risultati: [],
        suggerimento: q === "takipirina" ? "Tachipirina" : null,
      }
    })

    const onQueryChange = vi.fn()
    render(<SearchBar onSelect={vi.fn()} onQueryChange={onQueryChange} />)
    const input = screen.getByRole("combobox")

    // 1. Ricerca valida: badge "12 formulazioni" mostrato solo sulla prima riga del drug_id 012745.
    fireEvent.change(input, { target: { value: "tachipirina" } })
    await waitFor(() => {
      expect(screen.getByRole("listbox")).toBeInTheDocument()
    })
    expect(screen.getAllByText("12 formulazioni")).toHaveLength(1)

    // 2. Riducendo a 1 carattere ("a") i vecchi risultati spariscono subito e non parte fetch.
    const chiamatePrima = searchSpy.mock.calls.length
    fireEvent.change(input, { target: { value: "a" } })
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument()
    expect(onQueryChange).toHaveBeenCalledWith("a")
    await new Promise((r) => setTimeout(r, 300))
    expect(searchSpy.mock.calls.length).toBe(chiamatePrima)

    // 3. Refuso "takipirina": mostra bottone "Forse cercavi Tachipirina?" e nessun "Tylenol".
    fireEvent.change(input, { target: { value: "takipirina" } })
    const btnSugg = await screen.findByRole("button", {
      name: /Forse cercavi Tachipirina/i,
    })
    expect(btnSugg).toBeInTheDocument()
    expect(screen.queryByText(/Tylenol/i)).not.toBeInTheDocument()
  })
})

describe("GuidedMode", () => {
  const guidaMock: GuidaResponse = {
    farmaco_id: "012745_01",
    nome: "Tachipirina 1000 mg",
    principio_attivo: "Paracetamolo",
    documento: "Foglio illustrativo Tachipirina",
    schermate: [
      {
        id: "cosa_serve",
        titolo: "Cos'è e a cosa serve",
        icona: "info",
        descrizione: "A cosa serve il farmaco",
        testi: ["Indicato per il trattamento sintomatico della febbre."],
        fonti: [
          {
            blocco_id: "b1",
            documento: "Foglio illustrativo Tachipirina",
            sezione: "1. Cos'è e a cosa serve",
            paragrafo: "1",
            testo_evidenziato: "Indicato per il trattamento sintomatico della febbre.",
            verificata: true,
          },
        ],
      },
    ],
    riepilogo: ["Usare solo alle dosi indicate nel foglio illustrativo."],
    disclaimer: "Non sostituisce il parere del medico o del farmacista.",
  }

  it("applica i colori ad alto contrasto leggibili quando attivati", () => {
    render(<GuidedMode farmacoId="012745_01" initialGuida={guidaMock} />)

    const toggle = screen.getByRole("button", { name: /Alto contrasto/i })
    fireEvent.click(toggle)

    expect(document.documentElement.dataset.fcContrast).toBe("high")
    const tornaLink = screen.getByRole("link", { name: /Torna al foglio/i })
    expect(tornaLink.className).toContain("text-yellow-200")
    expect(
      screen.getByText(/Non sostituisce il medico o il farmacista/i)
    ).toBeInTheDocument()
  })
})

describe("ShareCard", () => {
  const schedaMock: SchedaResponse = {
    farmaco_id: "005982_01",
    nome: "Farmaco Test",
    principio_attivo: "Principio Test",
    documento: "Foglio illustrativo Farmaco Test",
    a_cosa_serve: "Trattamento dei sintomi lievi.",
    come_si_prende: "",
    cosa_non_fare: "Non assumere in caso di allergia.",
    quando_medico: "Se i sintomi peggiorano.",
    dose_dimenticata: "Non prenda una dose doppia.",
    dose_dimenticata_trovata: true,
    fonti: [
      {
        blocco_id: "b1",
        documento: "Foglio illustrativo Farmaco Test",
        sezione: "1. Che cos'è",
        paragrafo: "1",
        testo_evidenziato: "Trattamento dei sintomi lievi.",
        verificata: true,
      },
      {
        blocco_id: "b2",
        documento: "Foglio illustrativo Farmaco Test",
        sezione: "2. Avvertenze",
        paragrafo: "2",
        testo_evidenziato: "Non assumere in caso di allergia.",
        verificata: true,
      },
    ],
    disclaimer: "Non sostituisce il medico o il farmacista.",
  }

  it("mostra fallback ambra su sezione vuota, QR SVG, Copia link e sezioni citate", async () => {
    render(<ShareCard farmacoId="005982_01" initialScheda={schedaMock} />)

    expect(
      screen.getByText(/Questa informazione non è stata estratta automaticamente/)
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copia link" })).toBeInTheDocument()
    expect(
      screen.getByText(/Fonti AIFA citate \(2 passaggi\): 1\. Che cos'è · 2\. Avvertenze\./)
    ).toBeInTheDocument()
    expect(
      screen.getByText("Non sostituisce il medico o il farmacista.")
    ).toBeInTheDocument()

    await waitFor(() => {
      const qrImg = screen.getByAltText("Codice QR per aprire questa scheda")
      expect(qrImg.getAttribute("src")).toContain("data:image/svg+xml")
    })
  })
})

describe("FormulazioniSwitcher", () => {
  it("non renderizza nulla se esiste una sola formulazione", () => {
    const { container } = render(
      <FormulazioniSwitcher
        nomeFarmaco="Farmaco Singolo"
        formulazioni={[
          {
            id: "000001_01",
            nome: "Farmaco Singolo 10 mg",
            etichetta: "10 mg compresse",
            corrente: true,
          },
        ]}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it("mantiene visibile la formulazione corrente anche oltre la soglia ed espande tutte le 12", () => {
    const formulazioni = Array.from({ length: 12 }, (_, idx) => ({
      id: `012745_${String(idx + 1).padStart(2, "0")}`,
      nome: `TACHIPIRINA formulazione ${idx + 1}`,
      etichetta: `Formulazione ${idx + 1}`,
      corrente: idx === 8,
    }))

    render(
      <FormulazioniSwitcher
        nomeFarmaco="TACHIPIRINA formulazione 9"
        formulazioni={formulazioni}
      />
    )

    expect(
      screen.getByText("Stai leggendo la formulazione giusta?")
    ).toBeInTheDocument()
    expect(screen.getByText("12 formulazioni")).toBeInTheDocument()

    // La formulazione corrente (#9) è visibile già in modalità compatta con aria-current="page".
    const corrente = screen.getByRole("link", { name: "Formulazione 9" })
    expect(corrente).toHaveAttribute("aria-current", "page")
    expect(corrente).toHaveAttribute("href", "/farmaco/012745_09")
    expect(
      screen.queryByRole("link", { name: "Formulazione 12" })
    ).not.toBeInTheDocument()

    const espandi = screen.getByRole("button", {
      name: "Mostra tutte le 12 formulazioni",
    })
    expect(espandi).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(espandi)

    expect(
      screen.getByRole("link", { name: "Formulazione 12" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Mostra meno formulazioni" })
    ).toHaveAttribute("aria-expanded", "true")
  })

  it("resta espanso e mantiene l'ordine naturale cambiando formulazione dello stesso farmaco", () => {
    const buildList = (activeIdx: number) =>
      Array.from({ length: 12 }, (_, idx) => ({
        id: `012745_${String(idx + 1).padStart(2, "0")}`,
        nome: `TACHIPIRINA formulazione ${idx + 1}`,
        etichetta: `Formulazione ${idx + 1}`,
        corrente: idx === activeIdx,
      }))

    const { unmount } = render(
      <FormulazioniSwitcher
        nomeFarmaco="TACHIPIRINA formulazione 1"
        formulazioni={buildList(0)}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: "Mostra tutte le 12 formulazioni" })
    )
    unmount()

    // Simula navigazione client alla formulazione #10 dello stesso drug_id:
    // l'elenco deve restare espanso con tutte le 12 formulazioni nell'ordine originale.
    render(
      <FormulazioniSwitcher
        nomeFarmaco="TACHIPIRINA formulazione 10"
        formulazioni={buildList(9)}
      />
    )
    const links = screen.getAllByRole("link")
    expect(links).toHaveLength(12)
    expect(links.map((el) => el.textContent)).toEqual(
      Array.from({ length: 12 }, (_, idx) => `Formulazione ${idx + 1}`)
    )
    expect(links[9]).toHaveAttribute("aria-current", "page")
  })
})

describe("ScenarioWizard", () => {
  it("mostra gli 8 scenari, risolve gravidanza e allattamento e apre la fonte citata", async () => {
    vi.spyOn(api, "getScenari").mockResolvedValue({
      scenari: [
        { id: "dose_dimenticata", titolo: "Ho dimenticato una dose", icona: "orologio", descrizione: "Dimenticanza", urgenza: "normale" },
        { id: "dose_doppia", titolo: "Ho preso una dose doppia", icona: "doppia", descrizione: "Sovradosaggio", urgenza: "contatta_medico" },
        { id: "reazione_avversa", titolo: "Sto male dopo averlo preso", icona: "allerta", descrizione: "Reazione", urgenza: "emergenza" },
        { id: "alcol", titolo: "Posso bere alcol?", icona: "bicchiere", descrizione: "Alcol", urgenza: "normale" },
        { id: "gravidanza_allattamento", titolo: "Gravidanza e allattamento", icona: "cuore", descrizione: "Gravidanza", urgenza: "contatta_medico" },
        { id: "guida_macchinari", titolo: "Posso guidare o usare macchinari?", icona: "volante", descrizione: "Guida", urgenza: "normale" },
        { id: "bambini_anziani", titolo: "Bambini e anziani", icona: "famiglia", descrizione: "Età", urgenza: "contatta_medico" },
        { id: "conservazione_scadenza", titolo: "Come conservarlo e scadenza", icona: "termometro", descrizione: "Conservazione", urgenza: "normale" },
      ],
    })
    vi.spyOn(api, "risolviScenario").mockResolvedValue({
      scenario_id: "gravidanza_allattamento",
      farmaco_id: "012745_01",
      titolo: "Gravidanza e allattamento",
      risposta: "In gravidanza usare solo se necessario e alla dose più bassa efficace.",
      azione: "Chieda sempre consiglio al medico o al farmacista.",
      urgenza: "contatta_medico",
      trovato: true,
      fonti: [
        {
          blocco_id: "012745_01_2_07",
          documento: "Foglio illustrativo TACHIPIRINA",
          sezione: "2. Cosa deve sapere prima di prendere il medicinale",
          paragrafo: "Gravidanza e allattamento",
          testo_evidenziato: "In gravidanza usare solo se necessario",
          verificata: true,
        },
      ],
    })

    const onClose = vi.fn()
    const onHighlight = vi.fn()
    render(
      <ScenarioWizard
        farmacoId="012745_01"
        open={true}
        onClose={onClose}
        onHighlightSource={onHighlight}
      />
    )

    const btnGravidanza = await screen.findByRole("button", {
      name: /Gravidanza e allattamento/i,
    })
    expect(
      screen.getByRole("button", { name: /Come conservarlo e scadenza/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /Posso guidare o usare macchinari\?/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /Bambini e anziani/i })
    ).toBeInTheDocument()

    fireEvent.click(btnGravidanza)

    await waitFor(() => {
      expect(screen.getByText("Contatta il medico")).toBeInTheDocument()
    })
    expect(
      screen.getByText(/In gravidanza usare solo se necessario/i)
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: /Vai alla fonte: 2\. Cosa deve sapere/i })
    )
    expect(onHighlight).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe("InterazioniClient", () => {
  it("esegue un esempio rapido mostrando doppioni citati e link al foglio originale", async () => {
    const spy = vi.spyOn(api, "controllaInterazioni").mockResolvedValue({
      farmaci: [
        {
          id: "012745_01",
          nome: "TACHIPIRINA 1000 mg compresse",
          principio_attivo: "PARACETAMOLO",
          atc: "N02BE01",
        },
        {
          id: "026608_01",
          nome: "Efferalgan adulti 1000 mg compresse effervescenti",
          principio_attivo: "PARACETAMOLO",
          atc: "N02BE01",
        },
      ],
      stato: "segnalazioni_alte",
      sintesi: "Sono emerse segnalazioni importanti nei fogli illustrativi selezionati.",
      azione: "Mostri questo elenco al medico o al farmacista prima di assumere questi farmaci insieme.",
      doppioni: [
        {
          principio_attivo: "Paracetamolo",
          farmaci_coinvolti: [
            { id: "012745_01", nome: "TACHIPIRINA 1000 mg compresse" },
            { id: "026608_01", nome: "Efferalgan adulti 1000 mg compresse effervescenti" },
          ],
          stessa_specialita: false,
          gravita: "alta",
          messaggio: "Più medicinali selezionati contengono Paracetamolo.",
          fonti: [
            {
              blocco_id: "012745_01_2_06",
              documento: "Foglio illustrativo TACHIPIRINA",
              sezione: "2. Cosa deve sapere",
              paragrafo: "Altri medicinali e Tachipirina",
              testo_evidenziato: "medicinali che contengono paracetamolo.",
              verificata: true,
            },
          ],
        },
      ],
      interazioni: [],
      disclaimer:
        "Le informazioni provengono dal foglio illustrativo AIFA. Non sostituisce il medico o il farmacista.",
    })

    render(<InterazioniClient />)

    fireEvent.click(
      screen.getByRole("button", { name: /Tachipirina \+ Efferalgan/i })
    )

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        ["012745_01", "026608_01"],
        expect.any(AbortSignal)
      )
    })

    expect(
      await screen.findByText("Stesso principio attivo: Paracetamolo")
    ).toBeInTheDocument()
    const linkFonte = screen.getByRole("link", {
      name: /Leggi nel foglio originale: Foglio illustrativo TACHIPIRINA/i,
    })
    expect(linkFonte).toHaveAttribute(
      "href",
      "/farmaco/012745_01?fonte=012745_01_2_06"
    )
    expect(
      screen.getByRole("button", { name: "Ascolta il riepilogo" })
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Non sostituisce il medico o il farmacista/i)
    ).toBeInTheDocument()
  })

  it("in assenza di menzioni mostra esplicitamente che non garantisce assenza di interazioni", async () => {
    vi.spyOn(api, "controllaInterazioni").mockResolvedValue({
      farmaci: [
        { id: "034248_01", nome: "Gaviscon Advance", principio_attivo: "SODIO ALGINATO", atc: "A02BX13" },
        { id: "028242_02", nome: "DRAVYR 5% crema", principio_attivo: "ACICLOVIR", atc: "D06BB03" },
      ],
      stato: "nessuna_menzione_trovata",
      sintesi: "Nei fogli illustrativi analizzati non risultano menzioni esplicite.",
      azione:
        "L'assenza di menzioni nei fogli analizzati non garantisce che non esistano interazioni. Chieda sempre conferma al medico o al farmacista.",
      doppioni: [],
      interazioni: [],
      disclaimer:
        "Le informazioni provengono dal foglio illustrativo AIFA. Non sostituisce il medico o il farmacista.",
    })

    render(<InterazioniClient />)
    fireEvent.click(screen.getByRole("button", { name: /Aspirina \+ Moment/i }))

    expect(
      await screen.findByText("Nessuna menzione trovata nei fogli")
    ).toBeInTheDocument()
    expect(
      screen.getByText(/non garantisce che non esistano interazioni/i)
    ).toBeInTheDocument()
  })
})
