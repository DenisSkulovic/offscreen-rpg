import { DeveloperOption } from './developer-option';

/** One offered choice: whether it is ticked, and how to change that. */
interface Choice {
  checked: boolean;
  set: (checked: boolean) => void;
}

export function DeveloperOptions({
  inspect,
  scripted,
}: Readonly<{ inspect: Choice | null; scripted: Choice | null }>) {
  return (
    <>
      {inspect ? (
        <DeveloperOption
          id="inspect"
          label="Inspect (developer)"
          checked={inspect.checked}
          onChange={inspect.set}
        />
      ) : null}
      {scripted ? (
        <DeveloperOption
          id="scripted"
          label="Scripted run (developer)"
          checked={scripted.checked}
          onChange={scripted.set}
        />
      ) : null}
      {scripted?.checked ? (
        <p className="text-sm text-muted-foreground">
          Scripted mode (development only): writer steps use the built-in
          scripted model, not a live provider.
        </p>
      ) : null}
    </>
  );
}
