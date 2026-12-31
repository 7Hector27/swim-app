import { useEffect, type RefObject } from "react";

// After a form comes back with a problem, keyboard focus would otherwise be
// lost with the disabled submit button. Move it to the first field that has an
// error, or to the message at the top of the page. Fields point at their error
// through aria-describedby="<field>-error".
export function useFocusFormResult(
  state: { status: string },
  formRef: RefObject<HTMLFormElement | null>,
  messageRef: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (state.status === "idle") return;
    if (state.status === "field_errors") {
      formRef.current?.querySelector<HTMLElement>('[aria-describedby*="-error"]')?.focus();
      return;
    }
    messageRef.current?.focus();
  }, [state, formRef, messageRef]);
}
