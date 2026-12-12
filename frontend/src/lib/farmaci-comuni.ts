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

// Numero di farmaci unici nel catalogo (drug_id distinti in
// backend/data/rag/farmaci.json dopo validazione coerenza manifest).
export const TOTALE_FARMACI = 610
