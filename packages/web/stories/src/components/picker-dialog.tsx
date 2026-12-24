import { type ReactNode, type Ref, useId, useState } from 'react';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@offscreen/design-system';

/** The wide window every New Story picker opens; it scrolls inside at any height. */
export function PickerWindow({
  trigger,
  triggerRef,
  title,
  open,
  onOpenChange,
  children,
}: Readonly<{
  trigger: string;
  triggerRef?: Ref<HTMLButtonElement>;
  title: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}>) {
  return (
    <Dialog
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <DialogTrigger
        ref={triggerRef}
        render={<Button type="button" variant="outline" />}
      >
        {trigger}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export interface PickerItem {
  id: string;
  name: string;
  /** What the participant reads about it before choosing. */
  detail: ReactNode;
  /** What Select would do beyond choosing, shown beside it. */
  note?: string | undefined;
  selectable: boolean;
}

function ItemList({
  label,
  items,
  viewedId,
  onView,
}: Readonly<{
  label: string;
  items: readonly PickerItem[];
  viewedId: string;
  onView: (id: string) => void;
}>) {
  return (
    <ul
      aria-label={label}
      className="max-h-40 space-y-1 overflow-y-auto sm:max-h-none sm:border-r sm:border-border sm:pr-3"
    >
      {items.map((item) => (
        <li key={item.id}>
          <Button
            type="button"
            variant={item.id === viewedId ? 'secondary' : 'ghost'}
            aria-pressed={item.id === viewedId}
            className="h-auto min-h-11 w-full justify-start text-left whitespace-normal"
            onClick={() => {
              onView(item.id);
            }}
          >
            {item.name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function ItemDetails({ item }: Readonly<{ item: PickerItem }>) {
  return (
    <section
      aria-label={item.name}
      // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- a long description must scroll from the keyboard, and Safari focuses no scroll area by itself
      tabIndex={0}
      className="space-y-3 overflow-y-auto wrap-break-word"
    >
      <h3 className="text-lg font-semibold">{item.name}</h3>
      {item.detail}
    </section>
  );
}

function SelectFooter({
  item,
  onSelect,
}: Readonly<{ item: PickerItem; onSelect: (id: string) => void }>) {
  const noteId = useId();
  return (
    <DialogFooter className="sm:items-center">
      {item.note ? (
        <p id={noteId} className="sm:mr-auto">
          {item.note}
        </p>
      ) : null}
      <DialogClose
        render={<Button type="button" />}
        aria-describedby={item.note ? noteId : undefined}
        disabled={!item.selectable}
        onClick={() => {
          onSelect(item.id);
        }}
      >
        Select
      </DialogClose>
    </DialogFooter>
  );
}

/** A list beside the details of the item being viewed; only Select changes anything. */
export function PickerDialog({
  trigger,
  title,
  items,
  initialId,
  unavailable,
  failed,
  onSelect,
  onOpen,
}: Readonly<{
  trigger: string;
  title: string;
  items: readonly PickerItem[];
  /** The item viewed on opening; without a match, the first. */
  initialId: string | undefined;
  /** Why there is nothing to list. */
  unavailable: string;
  /** The items could not be read. */
  failed: boolean;
  onSelect: (id: string) => void;
  /** The dialog opens afresh. */
  onOpen?: () => void;
}>) {
  const [open, setOpen] = useState(false);
  const [viewedId, setViewedId] = useState<string>();
  const find = (id: string | undefined) => items.find((i) => i.id === id);
  const viewed = find(viewedId) ?? find(initialId) ?? items[0];
  return (
    <PickerWindow
      trigger={trigger}
      title={title}
      open={open}
      onOpenChange={(next) => {
        setViewedId(undefined);
        setOpen(next);
        if (next) {
          onOpen?.();
        }
      }}
    >
      {viewed ? (
        <>
          <div className="grid min-h-0 grid-rows-[minmax(6rem,auto)_minmax(8rem,1fr)] gap-4 overflow-y-auto sm:h-[50dvh] sm:grid-cols-[14rem_minmax(0,1fr)] sm:grid-rows-1">
            <ItemList
              label={title}
              items={items}
              viewedId={viewed.id}
              onView={setViewedId}
            />
            <ItemDetails item={viewed} />
          </div>
          <SelectFooter item={viewed} onSelect={onSelect} />
        </>
      ) : (
        <p role={failed ? 'alert' : 'status'}>{unavailable}</p>
      )}
    </PickerWindow>
  );
}
