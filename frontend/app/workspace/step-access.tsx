import type { Metadata } from "../lib/api-types";
import { RadioGroup, SelectField, TextAreaField } from "../components/fields";
import { type Draft, bind } from "./draft";

type Access = NonNullable<Metadata["access_level"]>;
const LICENCES: NonNullable<Metadata["licence"]>[] = ["CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "CC-BY-NC-SA-4.0", "CC0-1.0", "ODbL-1.0"];

function accessChoices(personal: boolean) {
  return [
    {
      value: "open",
      label: "Open: anyone can download it",
      disabled: personal,
      hint: personal ? "Not available: data that may identify people can't be open." : undefined,
    },
    { value: "cgiar", label: "CGIAR only: anyone signed in from a CGIAR centre" },
    { value: "organisation", label: "Organisation only: people in your organisation" },
    { value: "restricted", label: "Restricted: only people you approve" },
  ];
}

function PersonalData({ draft }: { draft: Draft }) {
  const { metadata: m, set } = draft;
  const answer = (value: string) => {
    if (value === "no") set({ personal_data: { answer: "no" } });
    else set({ personal_data: { answer: "yes", consent_scope: "" }, access_level: m.access_level === "open" ? null : m.access_level });
  };
  const pd = m.personal_data;
  return (
    <>
      <RadioGroup
        name="personal_data"
        label="Do any files contain information about people, such as names, phone numbers or exact farm locations?"
        choices={[{ value: "no", label: "No" }, { value: "yes", label: "Yes, or possibly" }]}
        value={pd?.answer ?? null}
        onChange={answer}
      />
      {pd?.answer === "yes" ? (
        <TextAreaField
          name="consent_scope"
          label="What did people agree to?"
          hint="For example: the survey consent form allowed sharing with researchers. Needed before you can submit."
          value={pd.consent_scope}
          onChange={(e) => { set({ personal_data: { answer: "yes", consent_scope: e.target.value } }); }}
        />
      ) : null}
    </>
  );
}

function WhoGetsIt({ draft }: { draft: Draft }) {
  const { metadata: m, set } = draft;
  const level = m.access_level ?? null;
  return (
    <>
      <RadioGroup
        name="access_level"
        label="Who can get the data?"
        hint="Everyone can always find and read the description; this decides who can download the files."
        choices={accessChoices(m.personal_data?.answer === "yes")}
        value={level}
        onChange={(value) => { set({ access_level: value as Access }); }}
      />
      {level && level !== "open" ? (
        <TextAreaField name="access_conditions" label="What should people asking for access know or agree to? (optional)" {...bind(draft, "access_conditions")} />
      ) : null}
    </>
  );
}

/** Step 3: personal data first, since its answer limits who may get the data. */
export function StepAccess({ draft }: { draft: Draft }) {
  return (
    <section aria-labelledby="access-h">
      <h2 id="access-h">3. Access and personal data</h2>
      <PersonalData draft={draft} />
      <WhoGetsIt draft={draft} />
      <SelectField
        name="licence"
        label="Licence"
        hint="How people may reuse the data once they have it. CC-BY-4.0 asks only for credit."
        options={LICENCES.map((l) => ({ value: l, label: l }))}
        {...bind(draft, "licence")}
      />
    </section>
  );
}
