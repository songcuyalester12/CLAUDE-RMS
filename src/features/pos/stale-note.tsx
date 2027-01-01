/** Shown above older information when asking for newer information failed. */
export function StaleNote() {
  return (
    <p role="status" className="text-sm font-medium text-warning">
      Could not refresh. Check the connection; this may be out of date.
    </p>
  );
}
