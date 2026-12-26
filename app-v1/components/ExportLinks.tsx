const LABELS: Array<[string, string]> = [
  ['contacts', 'Contacts'], ['companies', 'Companies'], ['deals', 'Deals'], ['tickets', 'Tickets'], ['activities', 'Activities'],
];

// Plain links (no JS): the browser downloads with the demo cookie attached.
export default function ExportLinks() {
  return (
    <nav aria-label="Download CSV" className="export-links" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '4px 0 16px' }}>
      <b style={{ marginRight: 4 }}>Download CSV:</b>
      {LABELS.map(([key, label]) => (
        <a
          key={key}
          href={`/api/export/${key}`}
          download
          className="pill"
          style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '0 14px', textDecoration: 'none' }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
