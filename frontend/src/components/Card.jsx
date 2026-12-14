// Card: rounded box with a title. NC-10 (Viet)
export default function Card({ title, extra, children, className = "" }) {
  return (
    <section className={"card " + className}>
      {title && <div className="cardhead"><h3>{title}</h3>{extra}</div>}
      {children}
    </section>
  );
}