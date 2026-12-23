import type { Manifest } from '../../shared/types/manifest.ts'
import type { Issue, Report, TargetReport } from '../../shared/types/report.ts'

export type Refused = { issues: Issue[] }
export type Checked = { manifest: Manifest; report: Report; aspects: number[] }

/** The package checks of the server, in this process. */
export interface Kernel {
  clear(): void
  /** False when the file is a working file that stays out of the package. */
  put(path: string, data: Uint8Array): boolean
  unzip(data: Uint8Array): { files: string[] } | Refused
  read(path: string): Uint8Array<ArrayBuffer>
  manifest(): { manifest: Manifest } | Refused
  check(): Checked | Refused
  target(i: number): Uint8Array<ArrayBuffer>
  pack(): Uint8Array<ArrayBuffer>
  rate(data: Uint8Array): { report: TargetReport } | Refused
}
export function boot(wasm: BufferSource): Promise<Kernel>
