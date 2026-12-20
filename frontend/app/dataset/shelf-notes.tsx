/** What the Data and Dictionary tabs say when there are no columns to show. */

export function Denied() {
  return (
    <p className="no-results">
      Column details are shown only to people with access to the data. The box above says how to get it.
    </p>
  );
}

export function NoTables() {
  return (
    <p className="no-results">
      <strong>0</strong> tables in this version. Tables appear here when a file is a spreadsheet or CSV.
    </p>
  );
}
