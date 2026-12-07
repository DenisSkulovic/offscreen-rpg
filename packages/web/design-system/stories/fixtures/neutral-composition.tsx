'use client';

import { useState } from 'react';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@offscreen/design-system';

/**
 * One deterministic neutral composition used by the maintained P2–P4 browser
 * proof. Sizes are fixed so regressions are comparable run to run.
 */
export const CHOICE_COUNT = 20;
export const REF_COUNT = 1000;
export const NAV_SECTIONS = 100;
export const NAV_CHILDREN = 49;
export const NAV_EXPANDED_INITIALLY = 4;
export const TABLE_ROWS_TOTAL = 1000;
export const TABLE_ROWS_RENDERED = 100;
export const INERT_TEXT_LENGTH = 40_000;

const choices = Array.from({ length: CHOICE_COUNT }, (_, index) => ({
  id: `choice-${String(index + 1).padStart(2, '0')}`,
  label: `Choice ${index + 1}`,
}));

const refs = Array.from({ length: REF_COUNT }, (_, index) => ({
  id: `ref-${String(index + 1).padStart(4, '0')}`,
  label: `Reference ${index + 1}`,
}));

const sections = Array.from({ length: NAV_SECTIONS }, (_, section) => ({
  id: `section-${section + 1}`,
  title: `Section ${section + 1}`,
  children: Array.from({ length: NAV_CHILDREN }, (_, child) => ({
    id: `section-${section + 1}-page-${child + 1}`,
    title: `Page ${section + 1}.${child + 1}`,
  })),
}));

const rows = Array.from({ length: TABLE_ROWS_RENDERED }, (_, index) => ({
  id: `row-${index + 1}`,
  name: `Record ${index + 1}`,
  value: (index * 37) % 1000,
}));

const inertText = 'neutral inert text '
  .repeat(Math.ceil(INERT_TEXT_LENGTH / 19))
  .slice(0, INERT_TEXT_LENGTH);

export function NeutralComposition() {
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState('');
  const invalid = name.trim().length === 0;
  const [submitted, setSubmitted] = useState(false);

  return (
    <div
      data-testid="neutral-composition"
      className="flex w-[40rem] max-w-full flex-col gap-6"
    >
      <Tabs defaultValue="form">
        <TabsList>
          <TabsTrigger value="form">Form</TabsTrigger>
          <TabsTrigger value="navigation">Navigation</TabsTrigger>
          <TabsTrigger value="data">Data</TabsTrigger>
        </TabsList>

        <TabsContent value="form" className="flex flex-col gap-4 pt-4">
          <form
            aria-label="Neutral form"
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              setSubmitted(true);
              if (!invalid) setPending(true);
            }}
          >
            <FieldGroup>
              <Field data-invalid={submitted && invalid ? true : undefined}>
                <FieldLabel htmlFor="neutral-name">Name</FieldLabel>
                <Input
                  id="neutral-name"
                  value={name}
                  aria-invalid={submitted && invalid ? true : undefined}
                  disabled={pending}
                  onChange={(event) => setName(event.target.value)}
                />
                <FieldDescription>Any non-empty text.</FieldDescription>
                {submitted && invalid ? (
                  <FieldError>Name is required.</FieldError>
                ) : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="neutral-choice">Choice</FieldLabel>
                <Select
                  value={selected}
                  onValueChange={(value) => setSelected(value)}
                >
                  <SelectTrigger id="neutral-choice" className="w-56">
                    <SelectValue placeholder="Pick a choice" />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((choice) => (
                      <SelectItem key={choice.id} value={choice.id}>
                        {choice.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="neutral-ref">Reference</FieldLabel>
                <Combobox items={refs.map((ref) => ref.id)}>
                  <ComboboxInput
                    id="neutral-ref"
                    groupClassName="w-56"
                    triggerLabel="Open reference list"
                    clearLabel="Clear reference"
                    showClear
                    placeholder="Search references"
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>No references found</ComboboxEmpty>
                    <ComboboxList>
                      {(id: string) => (
                        <ComboboxItem key={id} value={id}>
                          {id}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </Field>
            </FieldGroup>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner aria-label="Submitting" /> : null}
                Submit
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPending(false);
                  setSubmitted(false);
                  setName('');
                }}
              >
                Reset
              </Button>
              <span role="status" className="text-sm text-muted-foreground">
                {selected ? `Selected ${selected}` : 'Nothing selected'}
              </span>
            </div>
          </form>

          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>
              Open outer dialog
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Outer dialog</DialogTitle>
                <DialogDescription>Contains a nested dialog.</DialogDescription>
              </DialogHeader>
              <Dialog>
                <DialogTrigger render={<Button />}>
                  Open inner dialog
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Inner dialog</DialogTitle>
                    <DialogDescription>
                      Escape closes this dialog first.
                    </DialogDescription>
                  </DialogHeader>
                </DialogContent>
              </Dialog>
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="navigation" className="pt-4">
          <ScrollArea className="h-80 w-full rounded-md border">
            <nav aria-label="Document navigation" className="p-2">
              <ul className="flex flex-col gap-1">
                {sections.map((section, index) => (
                  <li key={section.id}>
                    <Collapsible defaultOpen={index < NAV_EXPANDED_INITIALLY}>
                      <CollapsibleTrigger
                        render={<Button variant="ghost" size="sm" />}
                      >
                        {section.title}
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="ml-4 flex flex-col">
                          {section.children.map((child) => (
                            <li key={child.id}>
                              <a
                                className="text-sm underline-offset-4 hover:underline"
                                href={`#${child.id}`}
                              >
                                {child.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                ))}
              </ul>
            </nav>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="data" className="flex flex-col gap-4 pt-4">
          <ScrollArea className="h-64 w-full rounded-md border">
            <Table>
              <TableCaption>
                {TABLE_ROWS_RENDERED} of {TABLE_ROWS_TOTAL} records shown
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Record</TableHead>
                  <TableHead>Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.name}</TableCell>
                    <TableCell>{row.value}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
          <ScrollArea className="h-24 w-full rounded-md border">
            <p
              data-testid="inert-text"
              className="p-2 text-xs break-words text-muted-foreground"
            >
              {inertText}
            </p>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );
}
