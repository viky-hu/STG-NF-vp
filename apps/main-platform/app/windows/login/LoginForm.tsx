export function LoginForm({
  message,
  onEnter,
}: {
  message: string | null;
  onEnter: () => void;
}) {
  return (
    <div className="svg-login-form">
      <div className="local-entry">
        <h2>本地检测</h2>
        {message && <p role="status">{message}</p>}
        <button type="button" className="svg-bracket-action" onClick={onEnter}>
          进入工作台
        </button>
      </div>
    </div>
  );
}
