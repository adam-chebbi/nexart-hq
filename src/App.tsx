import { useEffect } from "react";
import { Onboarding } from "./screens/Onboarding";
import { Shell } from "./screens/Shell";
import { Unlock } from "./screens/Unlock";
import { useStore } from "./store";
import { Mark } from "./ui/brand";

export default function App() {
  const { loaded, snapshot, init, locked, lang } = useStore();

  useEffect(() => {
    void init();
  }, [init]);

  if (!loaded) {
    return (
      <div className="boot" aria-busy>
        <Mark size={56} />
      </div>
    );
  }
  // Changing the language rebuilds the screens so every string follows.
  if (locked !== null) return <Unlock key={lang} name={locked} />;
  return snapshot ? <Shell key={lang} /> : <Onboarding key={lang} />;
}
