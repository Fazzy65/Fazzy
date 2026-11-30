import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="center-screen">
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', maxWidth: 420 }}>
        <span className="eyebrow">404</span>
        <h1 style={{ fontSize: '1.6rem' }}>That page does not exist</h1>
        <p className="small">The link may be out of date. Head back to your workspace or the home page.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link to="/app" className="btn">Open dashboard</Link>
          <Link to="/" className="btn btn-ghost">Home</Link>
        </div>
      </div>
    </div>
  );
}
