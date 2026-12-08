/** The inspection data has no documents yet, so none are listed or read. */
export function DocumentPanel() {
  return (
    <div className="space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <p>
        Document evidence is unavailable. The current inspection data covers
        only steps and tool calls.
      </p>
    </div>
  );
}
