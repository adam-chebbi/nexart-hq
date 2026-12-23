import { useEffect } from "react";
import { Onboarding } from "./screens/Onboarding";
import { Shell } from "./screens/Shell";
import { Unlock } from "./screens/Unlock";
import { useStore } from "./store";
import { Mark } from "./ui/brand";
import { UpdatePopup } from "./ui/UpdatePopup";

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
  const screen = locked !== null ? <Unlock key={lang} name={locked} /> : snapshot ? <Shell key={lang} /> : <Onboarding key={lang} />;
  return (
    <>
      {screen}
      <UpdatePopup />
    </>
  );
}
