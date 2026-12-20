import { BUILD_COMMIT, REPO_URL } from "./build";

export function App() {
  return (
    <footer>
      <p>
        Built from commit <code>{BUILD_COMMIT}</code>. The wallet is under construction; nothing on
        this page sends a request or moves funds yet. <a href={REPO_URL}>Source</a>
      </p>
    </footer>
  );
}
