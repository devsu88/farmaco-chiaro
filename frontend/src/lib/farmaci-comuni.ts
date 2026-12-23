// Lista curata dei farmaci più comuni mostrata in home.
// Gli id sono quelli del dataset AIFA (formato "NNNNNN_NN").

export interface FarmacoComune {
  id: string
  nome: string
}

export const FARMACI_COMUNI: FarmacoComune[] = [
  { id: "012745_03", nome: "Tachipirina 500 mg compresse" },
  { id: "025669_03", nome: "Moment 200 mg compresse rivestite" },
  { id: "004763_01", nome: "Aspirina 500 mg compresse" },
  { id: "034248_04", nome: "Gaviscon Advance compresse masticabili" },
  { id: "034764_02", nome: "Subitene 200 mg compresse rivestite" },
]

// Numero di foglietti nel catalogo (righe di backend/data/rag/farmaci.json,
// subset "uso domestico": 1.800 farmaci selezionati, 1.737 drug_id con
// foglietti indicizzati dopo dedupe e validazione coerenza manifest).
export const TOTALE_FARMACI = 2482
