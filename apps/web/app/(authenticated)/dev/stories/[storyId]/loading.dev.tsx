/** Shown while the server checks whether the workbench exists for this user. */
export default function WorkbenchLoading() {
  return (
    <main className="w-full p-4">
      <p role="status">Loading the workbench.</p>
    </main>
  );
}
