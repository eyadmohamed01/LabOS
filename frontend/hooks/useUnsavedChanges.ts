import { useEffect, useId } from "react";
import { useNavigationGuard } from "../components/providers/NavigationGuardProvider";

// Registers a form with the workspace navigation guard. While a submission is in
// progress the form counts as saving, not as unsaved, so leaving waits instead of
// offering to discard changes that are already being saved.
export function useUnsavedChanges(dirty: boolean, saving = false) {
  const id = useId();
  const { setFormState } = useNavigationGuard();

  useEffect(() => {
    setFormState(id, { dirty: dirty && !saving, saving });
  }, [id, dirty, saving, setFormState]);

  useEffect(() => () => setFormState(id, null), [id, setFormState]);
}
