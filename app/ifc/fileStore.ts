// Hands a locally opened IFC file from the viewer to the dashboard page (client-side navigation keeps it).
let pending: File | null = null;
export const setPendingFile = (f: File | null) => {
  pending = f;
};
export const takePendingFile = () => pending;
