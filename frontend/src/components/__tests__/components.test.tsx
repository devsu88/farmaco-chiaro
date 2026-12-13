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
import { PiuMenu } from "../PiuMenu"
import { AudioControls } from "../AudioControls"
import { OriginalDocument } from "../OriginalDocument"
import { AccessibilitaBar } from "../AccessibilitaBar"
import { PageLoader } from "../PageLoader"
import Home from "@/app/page"
import ClientPage from "@/app/farmaco/[id]/ClientPage"
import { GuidedMode } from "@/app/farmaco/[id]/guida/GuidedMode"
import { ShareCard } from "@/app/scheda/[id]/ShareCard"
import { InterazioniClient } from "@/app/interazioni/InterazioniClient"
import { api, type GuidaResponse, type SchedaResponse } from "@/lib/api"
import {
  analizzaContenutoDocumento,
  formattaEstrattoInterazione,
  formattaTestoLeggibile,
  formattaTitoloFonte,
} from "@/lib/format"
import { aggiungiRicercaRecente } from "@/lib/ricerche-recenti"
import { leggiStoricoChat } from "@/lib/versioni-generate"

let mockSearchParams = new URLSearchParams()
const mockRouterReplace = vi.fn()
const mockRouterPush = vi.fn()

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({
    replace: mockRouterReplace,
    push: mockRouterPush,
  }),
}))

vi.mock("qrcode", () => ({
  default: {
    toString: async () => "<svg><rect width='10' height='10'/></svg>",
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  mockSearchParams = new URLSearchParams()
  mockRouterReplace.mockReset()
  mockRouterPush.mockReset()
  window.localStorage.clear()
  window.sessionStorage.clear()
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

  it("interrompe una richiesta SSE in corso al click su Interrompi lasciando etichetta Risposta interrotta", async () => {
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(api, "chatStream").mockImplementation((_body, callbacks, signal) => {
      capturedSignal = signal
      callbacks?.onStatus?.("Cerco nel foglio illustrativo...", "ricerca")
      callbacks?.onDelta?.("Inizio risposta parziale")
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
    expect(screen.getByText("Risposta interrotta")).toBeInTheDocument()
    expect(screen.getByText("Inizio risposta parziale")).toBeInTheDocument()
  })

  it("mostra contatore caratteri 0/1000 con avviso al limite e non duplica titoli fonte uguali", async () => {
    vi.spyOn(api, "chatStream").mockResolvedValue({
      risposta: "Può causare effetti rari.",
      fonti: [
        {
          blocco_id: "012745_01_4_00",
          documento: "Foglio illustrativo TACHIPIRINA",
          sezione: "4. Possibili effetti indesiderati",
          paragrafo: "4. Possibili effetti indesiderati",
          testo_evidenziato: "Come tutti i medicinali...",
          verificata: true,
        },
      ],
      sessione_id: "sess-cnt",
      fallback_usato: false,
    })

    render(<ChatPanel farmacoId="012745_01" isOpen={true} onClose={vi.fn()} />)
    expect(screen.getByText("Massimo 1000 caratteri")).toBeInTheDocument()
    expect(screen.getByText("0/1000")).toBeInTheDocument()

    const input = screen.getByLabelText("Domanda sul farmaco")
    const testoLungo = "a".repeat(1005)
    fireEvent.change(input, { target: { value: testoLungo } })
    expect(screen.getByText("1000/1000")).toBeInTheDocument()
    expect(screen.getByText(/Limite massimo di 1000 caratteri/i)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: "Effetti?" } })
    fireEvent.click(screen.getByRole("button", { name: "Invia" }))

    const btnFonte = await screen.findByRole("button", {
      name: /Vai alla fonte 1:/i,
    })
    expect(btnFonte.textContent).toBe(
      "Vai alla fonte 1: 4. Possibili effetti indesiderati"
    )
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

  it("mostra fallback ambra su sezione vuota, QR SVG, Copia link, conteggio coerente passaggi/sezioni e footer legale", async () => {
    render(
      <ShareCard
        farmacoId="005982_01"
        initialScheda={{
          ...schedaMock,
          a_cosa_serve: "Adulti La dose è di 1 compressa ogni non meno di 4\n\nore.",
        }}
      />
    )

    expect(
      screen.getByText(/Questa informazione non è stata estratta automaticamente/)
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "Adulti — La dose è di 1 compressa ogni non meno di 4 ore."
      )
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copia link" })).toBeInTheDocument()
    expect(
      screen.getByText(
        /Fonti AIFA citate: 2 passaggi da 2 sezioni \(1\. Che cos'è · 2\. Avvertenze\)\./
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText("Non sostituisce il medico o il farmacista.")
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy"
    )
    expect(screen.getByRole("link", { name: "Termini d'uso" })).toHaveAttribute(
      "href",
      "/termini"
    )
    expect(screen.getByRole("link", { name: "Contatti" })).toHaveAttribute(
      "href",
      "/contatti"
    )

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

  it("adatta la CTA disabilitata a 0/1/2 farmaci, mostra subito il principio attivo e azzera l'avviso duplicato cercando altro", async () => {
    vi.spyOn(api, "search").mockResolvedValue({
      query: "moment",
      risultati: [
        {
          id: "025669_01",
          nome: "MOMENT 200 mg compresse rivestite",
          principio_attivo: "IBUPROFENE",
          motivo: "nome",
          score: 120,
        },
      ],
    })

    render(<InterazioniClient />)

    const cta0 = screen.getByRole("button", {
      name: "Seleziona almeno 2 medicinali",
    })
    expect(cta0).toBeDisabled()

    const input = screen.getByRole("combobox")
    fireEvent.change(input, { target: { value: "moment" } })
    const opt = await screen.findByRole("option")
    fireEvent.click(opt)

    // Principio attivo visibile subito e CTA aggiornata per 1 solo farmaco mancante.
    expect(screen.getByText("IBUPROFENE")).toBeInTheDocument()
    const cta1 = screen.getByRole("button", {
      name: "Aggiungi un altro medicinale per confrontare",
    })
    expect(cta1).toBeDisabled()
    expect(window.location.pathname + window.location.search).toBe(
      "/interazioni?farmaci=025669_01"
    )

    // Riselezione dello stesso farmaco -> avviso, che sparisce appena l'utente cerca altro.
    fireEvent.change(input, { target: { value: "moment" } })
    const opt2 = await screen.findByRole("option")
    fireEvent.click(opt2)
    expect(screen.getByText(/già nell'elenco/i)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: "tachi" } })
    expect(screen.queryByText(/già nell'elenco/i)).not.toBeInTheDocument()
  })

  it("segnala ?farmaco=xyz inesistente, ripulisce l'URL e ripristina selezioni da sessionStorage", async () => {
    mockSearchParams = new URLSearchParams("farmaco=xyz")
    vi.spyOn(api, "getFarmaco").mockRejectedValue(new Error("Not found"))

    const { unmount } = render(<InterazioniClient />)

    expect(
      await screen.findByText(/non è stato trovato nel catalogo/i)
    ).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe(
      "/interazioni"
    )
    unmount()

    // Reload senza query string con sessionStorage valorizzato -> ripristina entrambi i farmaci.
    mockSearchParams = new URLSearchParams()
    window.sessionStorage.setItem(
      "fc-interazioni-selezionati",
      JSON.stringify([
        { id: "012745_03", nome: "TACHIPIRINA 500 mg", principio_attivo: "PARACETAMOLO" },
        { id: "025669_01", nome: "MOMENT 200 mg", principio_attivo: "IBUPROFENE" },
      ])
    )
    render(<InterazioniClient />)

    expect(await screen.findByText("TACHIPIRINA 500 mg")).toBeInTheDocument()
    expect(screen.getByText("MOMENT 200 mg")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Controlla questi 2 farmaci" })
    ).toBeEnabled()
  })
})

describe("Wave 3 utility e controlli (format, PiuMenu, AudioControls)", () => {
  it("formattaTitoloFonte evita duplicati e formattaTestoLeggibile sistema interruzioni PDF", () => {
    expect(
      formattaTitoloFonte({
        sezione: "4. Possibili effetti indesiderati",
        paragrafo: "4. Possibili effetti indesiderati",
      })
    ).toBe("4. Possibili effetti indesiderati")
    expect(
      formattaTitoloFonte({
        sezione: "2. Avvertenze",
        paragrafo: "Gravidanza",
      })
    ).toBe("2. Avvertenze, Gravidanza")
    expect(
      formattaTestoLeggibile("Adulti La dose è di 1 compressa ogni non meno di 4\n\nore.")
    ).toBe("Adulti — La dose è di 1 compressa ogni non meno di 4 ore.")
  })

  it("PiuMenu contiene solo azioni secondarie non duplicate in header", () => {
    render(
      <PiuMenu
        semplificando={false}
        mostraRigenera={true}
        onCondividi={vi.fn()}
        onRigenera={vi.fn()}
        onStampa={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: "Altre funzioni" }))
    const items = screen.getAllByRole("menuitem").map((el) => el.textContent?.trim())
    expect(items).toEqual([
      "Condividi scheda",
      "Rigenera versione facile",
      "Stampa foglio",
    ])
  })

  it("AudioControls mostra Pausa/Riprendi, Ferma, velocità e avanzamento senza Riascolta durante la riproduzione", () => {
    const onTogglePause = vi.fn()
    const onStop = vi.fn()
    const onChangeRate = vi.fn()

    render(
      <AudioControls
        labelAscolta="Ascolta la versione facile"
        speaking={true}
        paused={false}
        loading={false}
        progress={42}
        rate={1}
        error={null}
        onSpeak={vi.fn()}
        onTogglePause={onTogglePause}
        onStop={onStop}
        onChangeRate={onChangeRate}
      />
    )

    expect(screen.queryByRole("button", { name: /Riascolta/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Pausa" }))
    expect(onTogglePause).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Ferma" }))
    expect(onStop).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: /Velocità audio 1x/i }))
    expect(onChangeRate).toHaveBeenCalledWith(1.15)
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42")
  })
})

describe("Wave 4 grafica, tabelle accessibili e rifinitura a11y", () => {
  it("OriginalDocument rende tabelle pediatriche come HTML <table> senza doppio scroll e preserva HighlightSpan", () => {
    const testoConTabella = [
      "Posologia per peso:",
      "",
      "| PESO | ETÀ | DOSE |",
      "| --- | --- | --- |",
      "| 21-25 kg | 6,5-8 anni | ½ compressa ogni 4 ore |",
      "",
      "Non      superare     le     6 somministrazioni.",
      "26-40 kg — 8-11 anni — 1 compressa ogni 6 ore",
    ].join("\n")

    const segmenti = analizzaContenutoDocumento(testoConTabella)
    expect(segmenti.filter((s) => s.tipo === "tabella")).toHaveLength(2)
    expect(
      segmenti.some(
        (s) => s.tipo === "testo" && s.contenuto.includes("Non      superare")
      )
    ).toBe(true)

    const { container } = render(
      <OriginalDocument
        documento={{
          farmaco_id: "012745_03",
          documento: "Foglio illustrativo TACHIPIRINA 500",
          sezioni: [
            {
              titolo: "3. Come usare Tachipirina",
              blocchi: [
                {
                  blocco_id: "012745_03_3_00",
                  paragrafo: "3. Come usare Tachipirina",
                  testo: testoConTabella,
                },
              ],
            },
          ],
        }}
        fonte={{
          blocco_id: "012745_03_3_00",
          documento: "Foglio illustrativo TACHIPIRINA 500",
          sezione: "3. Come usare Tachipirina",
          paragrafo: "3. Come usare Tachipirina",
          testo_evidenziato: "½ compressa ogni 4 ore",
          verificata: true,
        }}
      />
    )

    const docSection = screen.getByLabelText("Foglio illustrativo originale")
    expect(docSection.className).not.toContain("max-h-[70vh]")
    expect(docSection.className).not.toContain("overflow-y-auto")

    const tables = screen.getAllByRole("table")
    expect(tables).toHaveLength(2)
    expect(screen.getByRole("columnheader", { name: "PESO" })).toBeInTheDocument()
    expect(screen.getByRole("rowheader", { name: "21-25 kg" })).toBeInTheDocument()
    expect(screen.getByRole("cell", { name: "26-40 kg" })).toBeInTheDocument()
    expect(container.querySelector("mark")?.textContent).toBe(
      "½ compressa ogni 4 ore"
    )
  })

  it("AccessibilitaBar mostra i livelli espliciti 100% -> 112% -> 125% e disabilita agli estremi", () => {
    render(<AccessibilitaBar />)
    const btnMeno = screen.getByRole("button", { name: "Riduci dimensione testo" })
    const btnPiu = screen.getByRole("button", { name: "Aumenta dimensione testo" })

    expect(screen.getByText("100%")).toBeInTheDocument()
    expect(btnMeno).toBeDisabled()
    expect(btnPiu).toBeEnabled()

    fireEvent.click(btnPiu)
    expect(screen.getByText("112%")).toBeInTheDocument()
    expect(document.documentElement.dataset.fcFont).toBe("grande")
    expect(btnMeno).toBeEnabled()

    fireEvent.click(btnPiu)
    expect(screen.getByText("125%")).toBeInTheDocument()
    expect(document.documentElement.dataset.fcFont).toBe("molto-grande")
    expect(btnPiu).toBeDisabled()

    fireEvent.click(btnMeno)
    expect(screen.getByText("112%")).toBeInTheDocument()
  })

  it("GuidedMode usa AccessibilitaBar coerente (A-/100%/A+) e centra la progress bar in max-w-5xl", () => {
    render(
      <GuidedMode
        farmacoId="012745_01"
        initialGuida={{
          farmaco_id: "012745_01",
          nome: "Tachipirina 1000 mg",
          principio_attivo: "Paracetamolo",
          documento: "Foglio illustrativo Tachipirina",
          schermate: [
            {
              id: "cosa_serve",
              titolo: "Cos'è e a cosa serve",
              icona: "info",
              descrizione: "A cosa serve",
              testi: ["Indicato per febbre e dolore."],
              fonti: [],
            },
          ],
          riepilogo: ["Usa secondo foglio."],
          disclaimer: "Non sostituisce il medico o il farmacista.",
        }}
      />
    )

    expect(screen.queryByRole("button", { name: "Testo grande" })).not.toBeInTheDocument()
    expect(screen.getByText("100%")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Aumenta dimensione testo" })
    ).toBeInTheDocument()

    const progress = screen.getByRole("progressbar", {
      name: "Avanzamento del percorso",
    })
    expect(progress.parentElement?.className).toContain("max-w-5xl")
  })

  it("Home offre Annulla dopo la cancellazione delle ricerche recenti e le ripristina", () => {
    aggiungiRicercaRecente({
      id: "012745_03",
      nome: "TACHIPIRINA 500 mg compresse",
    })

    render(<Home />)
    expect(
      screen.getByRole("link", { name: "TACHIPIRINA 500 mg compresse" })
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: "Cancella le ricerche recenti" })
    )
    expect(
      screen.queryByRole("link", { name: "TACHIPIRINA 500 mg compresse" })
    ).not.toBeInTheDocument()
    expect(
      screen.getByText(/Ricerche recenti rimosse da questo dispositivo/i)
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Annulla" }))
    expect(
      screen.getByRole("link", { name: "TACHIPIRINA 500 mg compresse" })
    ).toBeInTheDocument()
  })

  it("PageLoader mostra skeleton .fc-skeleton e stato accessibile role=status", () => {
    const { container } = render(
      <PageLoader
        variante="farmaco"
        messaggio="Sto caricando il foglio illustrativo…"
      />
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "Sto caricando il foglio illustrativo…"
    )
    expect(container.querySelectorAll(".fc-skeleton").length).toBeGreaterThan(3)
  })
})

describe("Wave 5 fix residue QA (FC-03, FC-04, FC-05, FC-07, FC-08, FC-09)", () => {
  it("FC-03: Interrompi è fuori dall'area scorrevole, annulla subito e consente una nuova domanda", async () => {
    let callCount = 0
    vi.spyOn(api, "chatStream").mockImplementation((_body, callbacks, signal) => {
      callCount += 1
      if (callCount === 1) {
        callbacks?.onDelta?.("Prima risposta parziale")
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"))
          })
        })
      }
      return Promise.resolve({
        risposta: "Seconda risposta completa.",
        fonti: [],
        sessione_id: "sess-2",
        fallback_usato: false,
      })
    })

    render(<ChatPanel farmacoId="012745_03" isOpen={true} onClose={vi.fn()} />)
    fireEvent.click(
      screen.getByRole("button", { name: "A cosa serve questo farmaco?" })
    )

    const btnStop = await screen.findByRole("button", { name: "Interrompi" })
    expect(btnStop.closest('[aria-live="polite"]')).not.toHaveAttribute(
      "aria-relevant",
      "additions"
    )
    fireEvent.click(btnStop)

    expect(await screen.findByText("Risposta interrotta")).toBeInTheDocument()
    expect(screen.getByText("Prima risposta parziale")).toBeInTheDocument()

    // L'utente può inviare subito una nuova domanda senza reload.
    const input = screen.getByLabelText("Domanda sul farmaco")
    fireEvent.change(input, { target: { value: "Quante compresse?" } })
    fireEvent.click(screen.getByRole("button", { name: "Invia" }))

    expect(
      await screen.findByText("Seconda risposta completa.")
    ).toBeInTheDocument()
  })

  it("FC-04: conserva la cronologia chat in sessionStorage su reload/remount, isola per farmaco e tollera JSON corrotto", async () => {
    vi.spyOn(api, "chatStream").mockResolvedValue({
      risposta: "Serve per febbre e dolore.",
      fonti: [],
      sessione_id: "sess-persist",
      fallback_usato: false,
    })

    const { unmount } = render(
      <ChatPanel farmacoId="012745_03" isOpen={true} onClose={vi.fn()} />
    )
    fireEvent.click(
      screen.getByRole("button", { name: "A cosa serve questo farmaco?" })
    )
    expect(
      await screen.findByText("Serve per febbre e dolore.")
    ).toBeInTheDocument()
    unmount()

    // Simula ritorno da Guida o reload della stessa scheda.
    render(<ChatPanel farmacoId="012745_03" isOpen={true} onClose={vi.fn()} />)
    expect(
      await screen.findByText("Serve per febbre e dolore.")
    ).toBeInTheDocument()

    // Cambio farmaco: la cronologia di 012745_03 non appare su 025669_01.
    render(<ChatPanel farmacoId="025669_01" isOpen={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText(/domanda rapida qui sotto/i)).toBeInTheDocument()
    })

    // JSON corrotto in sessionStorage: gestito senza rompere.
    window.sessionStorage.setItem("fc-chat-storico-v1:012745_01", "{corrotto")
    expect(leggiStoricoChat("012745_01")).toEqual({
      messaggi: [],
      sessioneId: null,
    })
  })

  it("FC-05: ricostruisce la tabella pediatrica a 5 colonne con caption e th scope=row senza perdere numeri", () => {
    const bloccoT500 = [
      "DOSE MASSIMA QUANTE VOLTE AL",
      "",
      "PESO                         ETÀ                          DOSE                                            GIORNALIERA",
      "",
      "GIORNO? (NELLE 24 ORE)",
      "",
      "| 21-25 kg | 6,5 – inferiore a 8 anni ½ | Da ripetere, se necessario, 3 compresse |",
      "| --- | --- | --- |",
      "| approssimativamente | compressa | dopo 4 ore. |",
      "alla volta",
      "Non      superare     le     6",
      "somministrazioni nelle 24 ore.",
      "26-40 kg — 8-11 — anni 1 — Da ripetere, se necessario, 4 compresse",
      "approssimativamente — compressa — dopo 6 ore.",
      "alla volta",
      "Non     superare      le     4",
      "somministrazioni nelle 24 ore.",
    ].join("\n")

    const segmenti = analizzaContenutoDocumento(bloccoT500)
    const tabelle = segmenti.filter((s) => s.tipo === "tabella")
    expect(tabelle).toHaveLength(1)
    expect(tabelle[0].intestazione).toEqual([
      "Peso",
      "Età (indicativa)",
      "Dose singola",
      "Quante volte al giorno?",
      "Dose massima (nelle 24 ore)",
    ])
    expect(tabelle[0].righe).toHaveLength(2)
    expect(tabelle[0].righe[0][4]).toBe("3 compresse")
    expect(tabelle[0].righe[1][4]).toBe("4 compresse")

    render(
      <OriginalDocument
        documento={{
          farmaco_id: "012745_03",
          documento: "Foglio illustrativo TACHIPIRINA 500",
          sezioni: [
            {
              titolo: "3. Come usare Tachipirina",
              blocchi: [
                {
                  blocco_id: "012745_03_3_00",
                  paragrafo: "3. Come usare Tachipirina",
                  testo: bloccoT500,
                },
              ],
            },
          ],
        }}
      />
    )
    expect(
      screen.getByRole("region", { name: /Schema posologico per peso corporeo/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("columnheader", { name: "Dose massima (nelle 24 ore)" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("rowheader", { name: "21-25 kg" })
    ).toBeInTheDocument()
  })

  it("FC-07 & FC-08: formattaEstrattoInterazione e riepilogo passo 5 della Guida con separatore Adulti —", () => {
    expect(formattaEstrattoInterazione("se il\n\nparacetamolo è assunto")).toBe(
      "se il paracetamolo è assunto…"
    )
    expect(formattaEstrattoInterazione("avvertenza completa.")).toBe(
      "avvertenza completa."
    )

    render(
      <GuidedMode
        farmacoId="012745_03"
        initialGuida={{
          farmaco_id: "012745_03",
          nome: "Tachipirina 500 mg",
          principio_attivo: "Paracetamolo",
          documento: "Foglio illustrativo Tachipirina",
          schermate: [
            {
              id: "come_prendere",
              titolo: "Come si prende",
              icona: "pillola",
              descrizione: "Posologia",
              testi: ["Adulti — La dose raccomandata è 1 compressa."],
              fonti: [],
            },
          ],
          riepilogo: [
            "Adulti La dose raccomandata è di 1 compressa alla volta.",
          ],
          disclaimer: "Non sostituisce il medico o il farmacista.",
        }}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /Vedi il riepilogo/i }))
    expect(
      screen.getByText("Adulti — La dose raccomandata è di 1 compressa alla volta.")
    ).toBeInTheDocument()
  })

  it("FC-09: distingue i nomi accessibili di Nascondi chat e Chiudi chat con aria-expanded/aria-controls", () => {
    render(
      <ClientPage
        farmacoId="012745_03"
        initialFarmaco={{
          id: "012745_03",
          nome: "TACHIPIRINA 500 mg compresse",
          principio_attivo: "PARACETAMOLO",
          sezioni: {
            "1. Che cos'è": "Serve per febbre e dolore.",
          },
        }}
        initialDocumento={{
          farmaco_id: "012745_03",
          documento: "Foglio illustrativo TACHIPIRINA 500",
          sezioni: [
            {
              titolo: "1. Che cos'è",
              blocchi: [
                {
                  blocco_id: "012745_03_1_00",
                  paragrafo: "1. Che cos'è",
                  testo: "Serve per febbre e dolore.",
                },
              ],
            },
          ],
        }}
      />
    )

    const btnApri = screen.getByRole("button", { name: "Chat" })
    expect(btnApri).toHaveAttribute("aria-expanded", "false")
    expect(btnApri).toHaveAttribute("aria-controls", "pannello-chat")

    fireEvent.click(btnApri)

    const btnNascondi = screen.getByRole("button", { name: "Nascondi chat" })
    expect(btnNascondi).toHaveAttribute("aria-expanded", "true")
    expect(btnNascondi).toHaveAttribute("aria-controls", "pannello-chat")
    expect(
      screen.getByRole("button", { name: "Chiudi chat" })
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Chiudi chat" }))
    expect(screen.getByRole("button", { name: "Chat" })).toHaveAttribute(
      "aria-expanded",
      "false"
    )
  })

  it("FC-05 responsive: la tabella a 5 colonne usa lang='it', lg:table-fixed, colgroup bilanciato, wrapping e suggerimento solo mobile", () => {
    const testo5Col = [
      "DOSE MASSIMA QUANTE VOLTE AL",
      "",
      "PESO                         ETÀ                          DOSE                                            GIORNALIERA",
      "",
      "GIORNO? (NELLE 24 ORE)",
      "",
      "| 21-25 kg | 6,5 – inferiore a 8 anni ½ | Da ripetere, se necessario, 3 compresse |",
      "| --- | --- | --- |",
      "| approssimativamente | compressa | dopo 4 ore. |",
      "alla volta",
      "Non      superare     le     6",
      "somministrazioni nelle 24 ore.",
      "26-40 kg — 8-11 — anni 1 — Da ripetere, se necessario, 4 compresse",
      "approssimativamente — compressa — dopo 6 ore.",
      "alla volta",
      "Non     superare      le     4",
      "somministrazioni nelle 24 ore.",
    ].join("\n")

    const { container } = render(
      <OriginalDocument
        documento={{
          farmaco_id: "012745_03",
          documento: "Foglio illustrativo TACHIPIRINA 500",
          sezioni: [
            {
              titolo: "3. Come usare Tachipirina",
              blocchi: [
                {
                  blocco_id: "012745_03_3_00",
                  paragrafo: "3. Come usare Tachipirina",
                  testo: testo5Col,
                },
              ],
            },
          ],
        }}
      />
    )

    const table = container.querySelector("table")
    expect(table).not.toBeNull()
    expect(table).toHaveAttribute("lang", "it")
    expect(table?.className).toContain("lg:table-fixed")
    expect(table?.className).toContain("lg:min-w-0")

    const cols = Array.from(table?.querySelectorAll("colgroup col") ?? [])
    expect(cols).toHaveLength(5)
    expect(cols.map((c) => (c as HTMLElement).style.width)).toEqual([
      "15%",
      "21%",
      "16%",
      "32%",
      "16%",
    ])

    const cells = Array.from(table?.querySelectorAll("th, td") ?? [])
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      expect(cell.className).toContain("hyphens-auto")
      expect(cell.className).toContain("[overflow-wrap:anywhere]")
    }

    const hint = screen.getByText(/Scorri la tabella lateralmente/i)
    expect(hint.className).toContain("lg:hidden")
    expect(hint.className).toContain("print:hidden")
  })

  it("FC-10: il tema alto contrasto definisce token, ereditarietà universale e stati per chip, dropdown, blockquote e strong/code", async () => {
    const { readFileSync } = await import("node:fs")
    const { resolve } = await import("node:path")
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8")

    expect(css).toContain("--fc-hc-bg: #000000")
    expect(css).toContain("--fc-hc-fg: #fef9c3")
    expect(css).toContain("--fc-hc-accent: #fde047")
    expect(css).toContain('html[data-fc-contrast="high"] *:not(mark):not(mark *)')
    expect(css).toContain('html[data-fc-contrast="high"] .bg-blue-50\\/70')
    expect(css).toContain('html[data-fc-contrast="high"] blockquote')
    expect(css).toContain('html[data-fc-contrast="high"] code')
    expect(css).toContain('html[data-fc-contrast="high"] [role="listbox"] [role="option"][aria-selected="true"]')
    expect(css).toContain('html[data-fc-contrast="high"] [role="listbox"] [role="option"]:hover')
    expect(css).toContain('html[data-fc-contrast="high"] button:disabled')
    expect(css).toContain(":focus-visible")
    expect(css).toContain("@media screen")
  })
})
