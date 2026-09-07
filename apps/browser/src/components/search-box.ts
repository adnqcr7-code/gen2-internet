/**
 * Search box: debounced text input used to filter lists (explorer etc.).
 */

export interface SearchBoxOptions {
  placeholder?: string;
  initial?: string;
  onSearch: (query: string) => void;
  debounceMs?: number;
}

export function mountSearchBox(host: HTMLElement, options: SearchBoxOptions): () => void {
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = options.placeholder ?? 'Filter…';
  input.value = options.initial ?? '';
  input.setAttribute('aria-label', options.placeholder ?? 'Filter');
  Object.assign(input.style, {
    width: '100%',
    background: 'var(--bg-0)',
    border: '1px solid var(--line)',
    borderRadius: '12px',
    padding: '10px 14px',
    fontSize: '14px',
  });
  host.appendChild(input);

  const wait = options.debounceMs ?? 180;
  let timer = 0;
  const onInput = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => options.onSearch(input.value), wait);
  };
  input.addEventListener('input', onInput);
  return () => {
    window.clearTimeout(timer);
    input.removeEventListener('input', onInput);
    input.remove();
  };
}
