// lint-as: packages/blocks/src/blocks/hero/Component.tsx
// expect: none
import { useId } from "react";

export function Hero() {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>Hello</h2>
      <img src="/hero.png" alt="" />
    </section>
  );
}
