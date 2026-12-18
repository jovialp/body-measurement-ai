import { Measure } from "./measure";

export default function Page() {
  return (
    <main>
      <h1>Body measurement</h1>
      <p>Runs entirely in your browser. No video is uploaded, and the values are estimates.</p>
      <Measure />
    </main>
  );
}
