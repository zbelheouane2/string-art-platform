"use client";

export function PrintButton() {
  return (
    <button type="button" className="a-btn a-btn-sm" onClick={() => window.print()}>
      Imprimer
    </button>
  );
}
