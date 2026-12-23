import { useEffect } from "react";
import { Onboarding } from "./screens/Onboarding";
import { Shell } from "./screens/Shell";
import { useStore } from "./store";
import { Mark } from "./ui/brand";

export default function App() {
  const { loaded, snapshot, init } = useStore();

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
  return snapshot ? <Shell /> : <Onboarding />;
}
