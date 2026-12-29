import { Navigate } from 'react-router-dom';

// Legacy entry point; stock imports and single-batch receipt now share one page.
export function ReceiveBatch() {
  return <Navigate to="/import" replace />;
}
