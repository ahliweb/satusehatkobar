/**
 * Neutral labels for approval steps and timeline events.
 *
 * Product text pending the SSK i18n catalog: the strings are Indonesian because
 * they are shown to the staff of a district health office, and they name only the
 * kind of step, never a person or an official's real title, which the
 * organisation decides (docs/ssk/spec/organization.yaml). The person behind a
 * step is shown by the screens through the person directory, not stored here.
 */
export const SSK_ROLE_LABELS: Readonly<Record<string, string>> = {
  unit_head: "Atasan unit",
  secretary: "Sekretaris",
  admin_head: "Kepala tata usaha",
  finance_verifier: "Verifikator keuangan",
  final_approver: "Penyetuju akhir",
  commitment_officer: "Pejabat pembuat komitmen"
};

export function roleLabel(roleKey: string): string {
  return SSK_ROLE_LABELS[roleKey] ?? roleKey;
}

export const SSK_TIMELINE_TEXT = {
  created: { actor: "Penyusun", summary: "ST dibuat" },
  submitted: { actor: "Pengaju", summary: "ST diajukan" },
  cancelled: { actor: "Pembuat", summary: "ST dibatalkan" },
  issued: { actor: "Operator surat", summary: "Dokumen diterbitkan" },
  signed: {
    actor: "Operator surat",
    summary: "Pindaian bertanda tangan diterima"
  },
  revoked: { summary: "ST dicabut" },
  decision: {
    approve: "Disetujui",
    return: "Dikembalikan",
    reject: "Ditolak"
  }
} as const;
