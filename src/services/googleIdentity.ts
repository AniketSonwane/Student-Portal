type Receiver = (credential: string) => Promise<void>;

let initialized = false;
let receiver: Receiver | undefined;

// Google maintains one client per document. Only the mounted sign-in screen
// should receive a credential, even after route changes and theme switches.
export function mountGoogleButton(
  element: HTMLDivElement | null,
  theme: string,
  text: 'signin_with' | 'continue_with',
  receive: Receiver,
  ready: (mounted: boolean) => void,
) {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!element || !clientId || clientId.includes('your_google_client_id')) return;
  const render = () => {
    const id = window.google?.accounts?.id;
    if (!id) return;
    try {
      if (!initialized) {
        id.initialize({
          client_id: clientId,
          callback: ({ credential }: { credential?: string }) => {
            if (credential) void receiver?.(credential);
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        initialized = true;
      }
      receiver = receive;
      if (element.dataset.googleTheme === theme && element.childElementCount) return;
      element.replaceChildren();
      id.renderButton(element, {
        type: 'standard',
        theme: theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        width: Math.min(300, Math.max(200, (element.clientWidth || 280) - 12)),
        text,
        shape: 'rectangular',
        logo_alignment: 'left',
      });
      element.dataset.googleTheme = theme;
      ready(true);
    } catch {
      ready(false);
      console.warn('Unable to render Google sign-in button.');
    }
  };

  const script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
  if (window.google?.accounts?.id) render();
  else script?.addEventListener('load', render, { once: true });
  return () => {
    script?.removeEventListener('load', render);
    if (receiver === receive) receiver = undefined;
  };
}
