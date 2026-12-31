export const INVENTORY: string
export interface FailureSite {
  file: string
  line: number
  function: string
  form: string
  raises: string
  message: string
}
export interface InventorySite extends FailureSite {
  code: string | readonly string[] | null
  note?: string
}
export function scanSites(root: string): FailureSite[]
export function refreshInventory(root: string): {
  sites: InventorySite[]
  text: string
  uncoded: InventorySite[]
}
