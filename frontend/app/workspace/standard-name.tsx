import { useState } from "react";
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Text } from "react-aria-components";
import type { SchemaField, Term } from "../lib/api-types";
import type { FieldEdit } from "./dictionary-state";
import { useVocab } from "./use-vocab";

const NO_TERMINAG = "The terminag search isn't set up on this hub yet. Type the standard name yourself, or leave it empty.";

/** What a picked term fills in: only what the owner left empty, so their own words stay. */
function filled(field: SchemaField, term: Term): FieldEdit {
  return {
    standard_name: term.name,
    unit: field.unit ?? term.unit,
    description: field.description ?? term.description,
    rdfType: field.rdfType ?? (term.obo ? `http://purl.obolibrary.org/obo/${term.obo}` : null),
  };
}

type Props = { field: SchemaField; onEdit: (patch: FieldEdit) => void };

/** A column's terminag standard name: search and pick, or type it (a hub without terminag takes any text). */
export function StandardName({ field, onEdit }: Props) {
  const [asked, setAsked] = useState(""); // only what the owner types is searched, never a name filled in earlier
  const [picked, setPicked] = useState<string | null>(null); // a pick changes the value, which closes the list
  const { items, note } = useVocab<Term>("terminag", asked.trim(), NO_TERMINAG);
  return (
    <div className="field pick-many">
      <ComboBox
        allowsCustomValue
        allowsEmptyCollection
        items={items}
        inputValue={field.standard_name ?? ""}
        onInputChange={(value) => {
          if (value !== picked) { setAsked(value); setPicked(null); } // a pick writes its name here: no new search for it
          onEdit({ standard_name: value || null });
        }}
        value={picked}
        onChange={(key) => {
          const term = items.find((t) => t.name === key);
          if (term) { setPicked(term.name); setAsked(""); onEdit(filled(field, term)); }
        }}
      >
        <Label>Standard name</Label>
        <Text slot="description" className="hint">Search terminag; picking a name fills the empty unit, description and term address.</Text>
        <Input maxLength={300} />
        <Popover className="pick-popover" placement="bottom start">
          <ListBox<Term> className="pick-list" renderEmptyState={() => <p className="muted">{note}</p>}>
            {(term) => <ListBoxItem id={term.name} textValue={term.name}>{term.unit ? `${term.name} · ${term.unit}` : term.name}</ListBoxItem>}
          </ListBox>
        </Popover>
      </ComboBox>
    </div>
  );
}
