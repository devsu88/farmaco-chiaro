import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { HighlightSpan } from "../HighlightSpan"
import { EasyText } from "../EasyText"
import { ChatPanel } from "../ChatPanel"
import { SearchBar } from "../SearchBar"
import { GuidedMode } from "@/app/farmaco/[id]/guida/GuidedMode"
import { ShareCard } from "@/app/scheda/[id]/ShareCard"
import { api, type GuidaResponse, type SchedaResponse } from "@/lib/api"

vi.mock("qrcode", () => ({
  default: {
    toString: async () => "<svg><rect width='10' height='10'/></svg>",
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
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
  it("mostra l'avviso di verifica dosaggi quando dosaggiPreservati è false", () => {
    render(
      <EasyText
        unaFrase="Serve contro febbre e dolore."
        versioneFacile={["Prendere secondo foglio."]}
        glossario={[]}
        domandeFarmacista={[]}
        dosaggiPreservati={false}
        noteVerifica="Controlla la dose massima giornaliera nel foglio originale."
      />
    )
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(
      "Verifica sempre i dosaggi nel foglio illustrativo originale."
    )
    expect(alert).toHaveTextContent("Controlla la dose massima giornaliera")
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
    vi.spyOn(api, "chat").mockResolvedValue({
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

    fireEvent.keyDown(input, { key: "ArrowDown" })
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "risultato-ricerca-012745_01"
    )

    fireEvent.keyDown(input, { key: "Enter" })
    expect(onSelect).toHaveBeenCalledWith("012745_01", "Tachipirina 1000 mg")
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
