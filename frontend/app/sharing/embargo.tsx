import { BrowserForm, Field } from "../components/form";
import { TextAreaField } from "../components/fields";
import { type Dataset, day } from "../dataset/words";
import { type SharingResult, resultFor } from "./actions";

function Lift({ dataset, result }: { dataset: Dataset; result: SharingResult }) {
  return (
    <>
      <p>
        Embargoed until {dataset.embargo_until ? day(dataset.embargo_until) : "lifted by hand"}: {dataset.embargo_reason}
      </p>
      <BrowserForm result={resultFor(result, "lift")} legend="Lift the embargo" submit={["Lift embargo", "Lifting…"]} needs="Lifting the embargo" quiet>
        {() => <input type="hidden" name="intent" value="lift" />}
      </BrowserForm>
    </>
  );
}

function SetEmbargo({ result, tomorrow }: { result: SharingResult; tomorrow: string }) {
  return (
    <>
      <p className="muted">No embargo.</p>
      <details className="fold">
        <summary>Hold the files back with an embargo</summary>
        <p>An embargo holds the files back until you lift it; the record stays visible. It doesn&apos;t end by itself on the date.</p>
        <BrowserForm result={resultFor(result, "embargo")} legend="Set an embargo" submit={["Set embargo", "Saving…"]} needs="Setting an embargo" quiet>
          {(fields) => (
            <>
              <input type="hidden" name="intent" value="embargo" />
              <Field name="until" type="date" label="Until" min={tomorrow} error={fields.until} />
              <TextAreaField name="embargo-reason" label="Why the data is held back" hint="Readers see this on the dataset page." rows={3} maxLength={5000} error={fields["embargo-reason"]} />
            </>
          )}
        </BrowserForm>
      </details>
    </>
  );
}

/** Holds back the data, never the record; lifting is always a person's decision. */
export function EmbargoPart({ dataset, result, tomorrow }: { dataset: Dataset; result: SharingResult; tomorrow: string }) {
  return (
    <section aria-labelledby="embargo-h">
      <h2 id="embargo-h">Embargo</h2>
      {dataset.embargo_reason ? (
        <Lift dataset={dataset} result={result} />
      ) : (
        <SetEmbargo result={result} tomorrow={tomorrow} />
      )}
    </section>
  );
}
