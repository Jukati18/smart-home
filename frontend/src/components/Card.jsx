// Card: rounded box with a title. NC-10 (Viet)
// CHANGED: new optional "extra" prop = element shown on the right side of the title row (e.g. pager)
export default function Card({ title, extra, children, className = "" }) {
  return (
    <section className={"card " + className}>
      {title && <div className="cardhead"><h3>{title}</h3>{extra}</div>}
      {children}
    </section>
  );
}