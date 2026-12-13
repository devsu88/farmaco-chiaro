import type { FonteCitata } from "./api"

/**
 * Formatta il titolo di una fonte evitando di duplicare `sezione` e `paragrafo`
 * quando coincidono (es. nei blocchi body senza sottosezione H3 dedicata).
 */
export function formattaTitoloFonte(
  fonte: Pick<FonteCitata, "sezione" | "paragrafo">
): string {
  const sezione = (fonte.sezione || "").trim()
  const paragrafo = (fonte.paragrafo || "").trim()
  if (!sezione) return paragrafo
  if (!paragrafo) return sezione
  const sezLower = sezione.toLowerCase()
  const parLower = paragrafo.toLowerCase()
  if (sezLower === parLower || sezLower.endsWith(parLower)) {
    return sezione
  }
  return `${sezione}, ${paragrafo}`
}

const HEADING_INLINE_RE =
  /(^|\n)(Adulti(?: e adolescenti[^\n.]{0,50})?|Bambini(?: di peso[^\n.]{0,40}| di età[^\n.]{0,40})?|Adolescenti|Anziani|Uso nei bambini(?: e negli adolescenti)?|Modo di somministrazione|Durata del trattamento|Insufficienza renale|Insufficienza epatica)\s+(?=(?:La dose|Il dosaggio|I bambini|Gli adulti|Prenda|Assuma|Usi|Somministri|Non superare|In caso))/g

/**
 * Ricompone in sola visualizzazione (guida/scheda) le spezzature tipiche dei PDF AIFA
 * senza alterare i dati o gli offset di citazione del foglio originale.
 */
export function formattaTestoLeggibile(testo: string): string {
  if (!testo) return ""
  let out = testo.replace(/\r\n/g, "\n").trim()

  // 1. Ricongiunge a-capo doppi caduti a metà frase (es. "dopo non meno di 4\n\nore."
  //    o "riduzione\n\ndell'appetito)" o "componenti di questo\n\nmedicinale").
  out = out.replace(
    /([^\n.!?:;])\n{2,}(?=[a-zàèéìòù])/g,
    "$1 "
  )

  // 2. Aggiunge un separatore chiaro dopo intestazioni di fascia inline ("Adulti La dose...").
  out = out.replace(HEADING_INLINE_RE, "$1$2 — ")

  return out
}

/**
 * Formatta un estratto per la pagina Interazioni ricomponendo gli a-capo PDF spezzati
 * e aggiungendo un'ellissi solo se la frase resta visibilmente incompleta.
 */
export function formattaEstrattoInterazione(testo: string): string {
  const pulito = formattaTestoLeggibile(testo)
  if (!pulito) return ""
  if (/[.!?;)]$/.test(pulito)) return pulito
  return `${pulito}…`
}

export type SegmentoDocumento =
  | { tipo: "testo"; contenuto: string }
  | {
      tipo: "tabella"
      intestazione: string[] | null
      righe: string[][]
      didascalia?: string
    }

const PIPE_SEP_RE = /^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/
const TABELLA_HEADER_WORD_RE =
  /\b(?:PESO|ET[AÀ']|DOSE|DOSAGGIO|GIORNO|GIORNALIERA|POSOLOGIA|FREQUENZA|VOLUME|DILUIZIONE|SOMMINISTRAZION[EI]|COMPRESSE|BUSTINE|SUPPOSTE|GOCCE|ML|MG)\b/
const TABELLA_ROW_KEY_RE =
  /^(?:peso|et[àa']|adulti|bambini|adolescenti|lattanti|neonati|diluizione|volume|soluzione|\d+(?:[.,]\d+)?\s*(?:[-–]\s*\d+(?:[.,]\d+)?)?\s*(?:kg|g|mg|ml|mesi|anni|ore))/i
const TABELLA_VALORE_RE =
  /(?:\b(?:kg|mg|ml|mesi|anni|ore|compress[ae]|bustin[ae]|suppost[ae]|gocc[ei]|volta|ripetere|dose|dosi)\b|\d)/i

function èRigaPipe(riga: string): boolean {
  const t = riga.trim()
  return t.startsWith("|") && t.endsWith("|") && t.split("|").length >= 4
}

function dividiCellePipe(riga: string): string[] {
  return riga
    .trim()
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim())
}

function èIntestazioneTabella(celle: string[]): boolean {
  if (celle.length < 2) return false
  const testo = celle.join(" ")
  if (!TABELLA_HEADER_WORD_RE.test(testo)) return false
  const maiuscole = celle.filter((c) => {
    const lettere = c.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "")
    return lettere.length > 0 && lettere === lettere.toUpperCase()
  })
  return maiuscole.length >= Math.ceil(celle.length / 2)
}

function normalizzaRighe(
  intestazione: string[] | null,
  righe: string[][]
): { intestazione: string[] | null; righe: string[][] } {
  const tutte = intestazione ? [intestazione, ...righe] : righe
  const maxCols = Math.max(...tutte.map((r) => r.length), 0)
  const pad = (r: string[]) =>
    r.length < maxCols ? [...r, ...Array<string>(maxCols - r.length).fill("")] : r
  return {
    intestazione: intestazione ? pad(intestazione) : null,
    righe: righe.map(pad),
  }
}

function estraiCelleEmDash(riga: string, consentiDueColonne = false): string[] | null {
  const parti = riga
    .trim()
    .split(" — ")
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  const minCols = consentiDueColonne ? 2 : 3
  return parti.length >= minCols ? parti : null
}

function estraiCelleSpaziLarghi(riga: string): string[] | null {
  const t = riga.trim()
  if (!t || !/ {5,}/.test(t)) return null
  const celle = t
    .split(/ {5,}/)
    .map((c) => c.trim())
    .filter(Boolean)
  if (celle.length < 3) return null
  if (èIntestazioneTabella(celle)) return celle
  if (
    TABELLA_ROW_KEY_RE.test(celle[0]) &&
    celle.slice(1).some((c) => TABELLA_VALORE_RE.test(c))
  ) {
    return celle
  }
  return null
}

const PED_POST_TABLE_RE =
  /^(?:Per\s+bambini\s+di\s+peso|È\s+importante|Se\s+(?:lei|il\s+bambino)\s+soffr|Dosaggio\s+massimo|Pazienti\s+con\s+una\s+malattia|Durata\s+del\s+trattamento|Anziani\b|Istruzioni\b)/i

const PED_WEIGHT_START_RE =
  /(?:Peso\s+superiore\s+a(?:\s+\d+(?:[.,]\d+)?\s*kg)?|\bPeso\b(?=\s+Sopra\b)|\bsuperiore\s+a(?:\s+\d+(?:[.,]\d+)?\s*kg)?|\d+(?:[.,]\d+)?\s*[-–]\s*\d+(?:[.,]\d+)?\s*kg)/gi

const PED_DOSE_SINGOLA_RE =
  /(?:½\s*(?:compress[ae])?|1\/2\s*(?:compress[ae])?|\d+(?:\s*o\s*\d+)?\s*(?:compress[ae]|bustin[ae]|suppost[ae]))(?:\s+alla\s+volta)?(?:\s*\([^)]*\))?/i

const PED_DOSE_MAX_BEFORE_DOPO_RE =
  /(\d+\s*(?:compresse|bustine|supposte))\s+(?=(?:approssimativamente\s+)?(?:compress[ae]\s+|volta\s+)?dopo\b)/i

const PED_DOSE_MAX_AFTER_ORE_RE =
  /(dopo\s+(?:un\s+intervallo\s+di\s+(?:almeno\s+)?)?\d+(?:\s*[-–]\s*\d+)?\s*ore\.?)\s*(\d+\s*(?:compresse|bustine|supposte))/i

function _contaNumeri(testo: string): Map<string, number> {
  const mappa = new Map<string, number>()
  const matches = testo.match(/(?:½|\d+(?:[.,]\d+)?)/g) ?? []
  for (const m of matches) {
    mappa.set(m, (mappa.get(m) ?? 0) + 1)
  }
  return mappa
}

function _analizzaTabellaPediatrica5Colonne(
  righe: string[],
  startIdx: number
): {
  consumate: number
  trailingTail?: string
  segmento: Extract<SegmentoDocumento, { tipo: "tabella" }>
} | null {
  const prima = righe[startIdx].trim()
  if (!/^(?:DOSE\s+MASSIMA\b|PESO\b)/i.test(prima)) {
    return null
  }

  let headerEnd = -1
  for (let len = 1; len <= 6 && startIdx + len <= righe.length; len += 1) {
    const finestra = righe.slice(startIdx, startIdx + len).join(" ")
    if (
      /\bPESO\b/i.test(finestra) &&
      /\bET[AÀ](?:['’])?/i.test(finestra) &&
      /\bQUANTE\s+VOLTE\b/i.test(finestra) &&
      /\bDOSE\s+MASSIMA\b/i.test(finestra)
    ) {
      headerEnd = startIdx + len
      while (headerEnd < righe.length) {
        const coda = righe[headerEnd].trim()
        if (
          !coda ||
          /^(?:ORIENTATIVA\b|GIORNALIERA\b|\(NELLE\s+24\s+ORE\)|GIORNO\?)/i.test(
            coda
          )
        ) {
          headerEnd += 1
          continue
        }
        break
      }
      break
    }
  }
  if (headerEnd === -1) return null

  let bodyEnd = headerEnd
  let trailingTail = ""
  while (bodyEnd < righe.length) {
    const t = righe[bodyEnd].trim()
    if (t && PED_POST_TABLE_RE.test(t)) break
    const mMid = t.match(
      /(Per\s+bambini\s+di\s+peso\b.*|È\s+importante\b.*|Se\s+(?:lei|il\s+bambino)\s+soffr.*)/i
    )
    if (mMid && mMid.index !== undefined && mMid.index > 0) {
      trailingTail = t.slice(mMid.index).trim()
      break
    }
    bodyEnd += 1
  }
  const righeCorpo =
    trailingTail && bodyEnd < righe.length
      ? [
          ...righe.slice(headerEnd, bodyEnd),
          righe[bodyEnd].slice(
            0,
            righe[bodyEnd].toLowerCase().indexOf(trailingTail.slice(0, 18).toLowerCase())
          ),
        ]
      : righe.slice(headerEnd, bodyEnd)
  const corpoGrezzo = righeCorpo.join("\n").trim()
  if (!corpoGrezzo) return null

  const piatto = corpoGrezzo
    .replace(/\|(?:\s*:?-{2,}:?\s*\|)+/g, " ")
    .replace(/[|—]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  const iniziRaw = Array.from(piatto.matchAll(PED_WEIGHT_START_RE))
  // Se una riga inizia con "Peso" (es. "Peso Sopra 15 anni ... superiore a ... 50 kg"),
  // evita di spezzare di nuovo sul successivo "superiore a" della stessa riga.
  const inizi = iniziRaw.filter((m, idx) => {
    if (
      idx > 0 &&
      /^superiore\s+a/i.test(m[0]) &&
      /^Peso$/i.test(iniziRaw[idx - 1][0])
    ) {
      return false
    }
    return true
  })
  if (inizi.length < 2) return null

  const righeRicostruite: string[][] = []
  for (let idx = 0; idx < inizi.length; idx += 1) {
    const inizio = inizi[idx].index ?? 0
    const fine =
      idx + 1 < inizi.length
        ? (inizi[idx + 1].index ?? piatto.length)
        : piatto.length
    let blocco = piatto.slice(inizio, fine).trim()
    let peso = inizi[idx][0].replace(/\s+/g, " ").trim()
    blocco = blocco.slice(inizi[idx][0].length).trim()

    if (/^Peso$/i.test(peso)) {
      if (/\bsuperiore\s+a\b/i.test(blocco)) {
        blocco = blocco
          .replace(/\bsuperiore\s+a\b/i, "")
          .replace(/\s+/g, " ")
          .trim()
        peso = "Peso superiore a"
      } else if (/\bsuperiore\b/i.test(blocco) && /\ba\s+\d+(?:[.,]\d+)?\s*kg\b/i.test(blocco)) {
        blocco = blocco
          .replace(/\bsuperiore\b/i, "")
          .replace(/\ba\s+(?=\d+(?:[.,]\d+)?\s*kg\b)/i, "")
          .replace(/\s+/g, " ")
          .trim()
        peso = "Peso superiore a"
      }
    }

    // Se "Peso superiore a" / "superiore a" è stato separato dal valore "XX kg" dal layout PDF, lo ricongiungiamo.
    if (!/\bkg\b/i.test(peso)) {
      const mKg = blocco.match(/\b(\d+(?:[.,]\d+)?\s*kg)\b/i)
      if (mKg && mKg.index !== undefined) {
        peso = `${peso} ${mKg[1].replace(/\s+/g, " ").trim()}`
        blocco = (
          blocco.slice(0, mKg.index) +
          blocco.slice(mKg.index + mKg[0].length)
        )
          .replace(/\s+/g, " ")
          .trim()
      }
    }

    let doseMax = ""
    const mBefore = PED_DOSE_MAX_BEFORE_DOPO_RE.exec(blocco)
    if (mBefore) {
      doseMax = mBefore[1].replace(/\s+/g, " ").trim()
      blocco = (
        blocco.slice(0, mBefore.index) +
        blocco.slice(mBefore.index + mBefore[0].length)
      )
        .replace(/\s+/g, " ")
        .trim()
    } else {
      const mAfter = PED_DOSE_MAX_AFTER_ORE_RE.exec(blocco)
      if (mAfter) {
        doseMax = mAfter[2].replace(/\s+/g, " ").trim()
        blocco = (
          blocco.slice(0, mAfter.index) +
          mAfter[1] +
          blocco.slice(mAfter.index + mAfter[0].length)
        )
          .replace(/\s+/g, " ")
          .trim()
      }
    }

    const idxRipetere = blocco.search(/\bDa\s+ripetere\b/i)
    if (idxRipetere === -1) return null
    let quanteVolte = blocco.slice(idxRipetere).replace(/\s+/g, " ").trim()
    const primaRipetere = blocco.slice(0, idxRipetere).trim()

    let mDose = PED_DOSE_SINGOLA_RE.exec(primaRipetere)
    if (!mDose) {
      mDose = /(?:½|1\/2|\d+(?:\s*o\s*\d+)?)\s*$/i.exec(primaRipetere)
    }
    if (!mDose) return null

    let eta = (
      primaRipetere.slice(0, mDose.index) +
      " " +
      primaRipetere.slice(mDose.index + mDose[0].length)
    )
      .replace(/\s+/g, " ")
      .trim()
    let doseSingola = mDose[0].replace(/\s+/g, " ").trim()

    // Se l'unità ("compressa" / "bustina") era finita prima di "dopo X ore" in `quanteVolte`, ricongiungila a `doseSingola`.
    if (
      /^(?:½|1\/2|\d+)$/.test(doseSingola) &&
      /\b(?:compress[ae]|bustin[ae]|suppost[ae])\s+dopo\b/i.test(quanteVolte)
    ) {
      const mComp = quanteVolte.match(
        /\b(compress[ae]|bustin[ae]|suppost[ae])\s+(?=dopo\b)/i
      )
      if (mComp && mComp.index !== undefined) {
        doseSingola = `${doseSingola} ${mComp[1]}`
        quanteVolte = (
          quanteVolte.slice(0, mComp.index) +
          quanteVolte.slice(mComp.index + mComp[0].length)
        )
          .replace(/\s+/g, " ")
          .trim()
      }
    }

    // Se "approssimativamente" era finito in `quanteVolte` subito prima di `compressa` o `volta` o `dopo`,
    // lo riportiamo in `eta` (da cui proviene nel layout AIFA).
    if (/\bapprossimativamente\b/i.test(quanteVolte)) {
      quanteVolte = quanteVolte
        .replace(/\bapprossimativamente\b/gi, "")
        .replace(/\s+/g, " ")
        .trim()
      if (!/\bapprossimativamente\b/i.test(eta)) {
        eta = `${eta} approssimativamente`.trim()
      }
    }

    // Se "volta" (residuo di "alla volta") è rimasto all'inizio di `quanteVolte`, spostalo in `doseSingola`.
    if (/\b(?:alla\s+)?volta\b/i.test(quanteVolte)) {
      if (!/\balla\s+volta\b/i.test(doseSingola)) {
        doseSingola = `${doseSingola} alla volta`.replace(/\balla\s+alla\s+volta\b/i, "alla volta")
      }
      quanteVolte = quanteVolte
        .replace(/\b(?:alla\s+)?volta\b/gi, "")
        .replace(/\s+/g, " ")
        .trim()
    }

    // Se `doseSingola` termina con "alla" e `eta` o `quanteVolte` aveva "volta", normalizza "alla volta".
    if (/\balla$/i.test(doseSingola)) {
      doseSingola = `${doseSingola} volta`
    }
    if (/\balla$/i.test(eta)) {
      eta = eta.replace(/\s*alla$/i, "").trim()
      if (!/\balla\s+volta\b/i.test(doseSingola)) {
        doseSingola = `${doseSingola} alla volta`
      }
    }

    const mCorr = eta.match(/\(\s*corrispondenti\s+a[^)]*\)/i)
    if (mCorr) {
      doseSingola = `${doseSingola} ${mCorr[0].replace(/\s+/g, " ").trim()}`
      eta = eta.replace(mCorr[0], "").replace(/\s+/g, " ").trim()
    }
    if (/\balla\s+volta\b/i.test(eta)) {
      if (!/\balla\s+volta\b/i.test(doseSingola)) {
        doseSingola = `${doseSingola} alla volta`
      }
      eta = eta.replace(/\balla\s+volta\b/gi, "").replace(/\s+/g, " ").trim()
    }

    // Fallback: se `doseMax` era finita altrove nella prima frase (es. prima di `dopo` senza match), prova alla fine di `quanteVolte`.
    if (!doseMax) {
      const mTailMax = quanteVolte.match(
        /(\d+\s*(?:compresse|bustine|supposte))\s*$/i
      )
      if (mTailMax && mTailMax.index !== undefined) {
        doseMax = mTailMax[1].replace(/\s+/g, " ").trim()
        quanteVolte = quanteVolte.slice(0, mTailMax.index).trim()
      }
    }

    if (!peso || !eta || !doseSingola || !quanteVolte || !doseMax) {
      return null
    }
    righeRicostruite.push([peso, eta, doseSingola, quanteVolte, doseMax])
  }

  const attesi = _contaNumeri(corpoGrezzo)
  const trovati = _contaNumeri(
    righeRicostruite.map((r) => r.join(" ")).join(" ")
  )
  for (const [num, qty] of attesi.entries()) {
    if ((trovati.get(num) ?? 0) < qty) {
      return null
    }
  }

  return {
    consumate: bodyEnd - startIdx,
    trailingTail,
    segmento: {
      tipo: "tabella",
      didascalia:
        "Schema posologico per peso corporeo, età, dose e dose massima nelle 24 ore",
      intestazione: [
        "Peso",
        "Età (indicativa)",
        "Dose singola",
        "Quante volte al giorno?",
        "Dose massima (nelle 24 ore)",
      ],
      righe: righeRicostruite,
    },
  }
}

/**
 * Divide un blocco testuale AIFA in paragrafi e tabelle strutturate (Markdown pipe,
 * righe tabellari separate da ` — ` e righe posologiche a colonne) senza rimuovere
 * né alterare alcun carattere o dosaggio del testo originale.
 */
export function analizzaContenutoDocumento(testo: string): SegmentoDocumento[] {
  if (!testo) return []
  const righe = testo.replace(/\r\n/g, "\n").split("\n")
  const segmenti: SegmentoDocumento[] = []
  let bufferTesto: string[] = []

  const svuotaTesto = () => {
    const unito = bufferTesto.join("\n").replace(/^\n+|\n+$/g, "")
    if (unito) {
      segmenti.push({ tipo: "testo", contenuto: unito })
    }
    bufferTesto = []
  }

  let i = 0
  while (i < righe.length) {
    const riga = righe[i]

    // 0. Tabella pediatrica AIFA a 5 colonne (intestazione multilinea + righe frammentate)
    const ped = _analizzaTabellaPediatrica5Colonne(righe, i)
    if (ped) {
      svuotaTesto()
      segmenti.push(ped.segmento)
      if (ped.trailingTail) {
        bufferTesto.push(ped.trailingTail)
        i += ped.consumate + 1
      } else {
        i += ped.consumate
      }
      continue
    }

    // 1. Tabella Markdown pipe (| col1 | col2 | ...)
    if (èRigaPipe(riga)) {
      const gruppo: string[] = []
      while (i < righe.length && èRigaPipe(righe[i])) {
        gruppo.push(righe[i])
        i += 1
      }
      const haSeparatore = gruppo.length >= 2 && PIPE_SEP_RE.test(gruppo[1].trim())
      const righeDati = gruppo
        .filter((r) => !PIPE_SEP_RE.test(r.trim()))
        .map(dividiCellePipe)
      if (righeDati.length > 0) {
        svuotaTesto()
        let intestazione: string[] | null = null
        let corpo = righeDati
        if (
          haSeparatore &&
          righeDati.length >= 2 &&
          (èIntestazioneTabella(righeDati[0]) ||
            !/^\d/.test(righeDati[0][0] ?? ""))
        ) {
          intestazione = righeDati[0]
          corpo = righeDati.slice(1)
        } else if (èIntestazioneTabella(righeDati[0]) && righeDati.length >= 2) {
          intestazione = righeDati[0]
          corpo = righeDati.slice(1)
        }
        const norm = normalizzaRighe(intestazione, corpo)
        segmenti.push({
          tipo: "tabella",
          intestazione: norm.intestazione,
          righe: norm.righe,
        })
      }
      continue
    }

    // 2. Righe tabellari separate da " — " (almeno 3 celle nella prima riga)
    const celleDash = estraiCelleEmDash(riga, false)
    if (celleDash) {
      svuotaTesto()
      const gruppo: string[][] = [celleDash]
      i += 1
      while (i < righe.length) {
        const prox = estraiCelleEmDash(righe[i], true)
        if (!prox) break
        gruppo.push(prox)
        i += 1
      }
      const haHeader = gruppo.length >= 2 && èIntestazioneTabella(gruppo[0])
      const norm = normalizzaRighe(
        haHeader ? gruppo[0] : null,
        haHeader ? gruppo.slice(1) : gruppo
      )
      segmenti.push({
        tipo: "tabella",
        intestazione: norm.intestazione,
        righe: norm.righe,
      })
      continue
    }

    // 3. Righe posologiche/pediatriche a colonne larghe (es. PESO  ETÀ  DOSE  GIORNALIERA)
    const celleSpazi = estraiCelleSpaziLarghi(riga)
    if (celleSpazi) {
      svuotaTesto()
      const gruppo: string[][] = [celleSpazi]
      i += 1
      while (i < righe.length) {
        const prox = estraiCelleSpaziLarghi(righe[i])
        if (!prox) break
        gruppo.push(prox)
        i += 1
      }
      const haHeader = èIntestazioneTabella(gruppo[0])
      const norm = normalizzaRighe(
        haHeader ? gruppo[0] : null,
        haHeader ? gruppo.slice(1) : gruppo
      )
      segmenti.push({
        tipo: "tabella",
        intestazione: norm.intestazione,
        righe: norm.righe,
      })
      continue
    }

    bufferTesto.push(riga)
    i += 1
  }

  svuotaTesto()
  return segmenti
}
