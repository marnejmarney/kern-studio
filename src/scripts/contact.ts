/**
 * MD KERN — contact form
 * Client-side validation + honest delivery states.
 * Nothing is ever reported as sent unless the configured endpoint confirms it.
 */

interface ContactI18n {
  lang: string;
  endpoint: string;
  errors: Record<string, string>;
  status: {
    sending: string;
    successTitle: string;
    successText: string;
    errorTitle: string;
    notConfigured: string;
    unavailable: string;
    rejected: string;
    mailto: string;
    configHint: string;
  };
  submit: string;
  submitting: string;
}

interface KernConfigShape {
  contactEndpoint?: string;
  contactEmail?: string;
  /** Web3Forms access key — when set, inquiries are e-mailed via Web3Forms. */
  web3formsKey?: string;
}

const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit';

type FieldName = 'name' | 'company' | 'email' | 'phone' | 'projectType' | 'budget' | 'message' | 'consent';

const FIELD_ORDER: FieldName[] = ['name', 'company', 'email', 'phone', 'projectType', 'budget', 'message', 'consent'];

function getRuntimeConfig(): KernConfigShape {
  return ((window as unknown as { KERN_CONFIG?: KernConfigShape }).KERN_CONFIG ?? {}) as KernConfigShape;
}

function setupContactForm(form: HTMLFormElement): void {
  const dataEl = form.querySelector<HTMLScriptElement>('[data-contact-i18n]');
  if (!dataEl) return;
  let i18n: ContactI18n;
  try {
    i18n = JSON.parse(dataEl.textContent ?? '') as ContactI18n;
  } catch {
    return;
  }

  const submitBtn = form.querySelector<HTMLButtonElement>('[data-contact-submit]');
  const submitLabel = form.querySelector<HTMLElement>('[data-contact-submit-label]');
  const statusBox = form.querySelector<HTMLElement>('[data-contact-status]');
  const projectSelect = form.querySelector<HTMLSelectElement>('#contact-project');
  const prefillScript = document.querySelector<HTMLScriptElement>('[data-contact-prefill]');
  let prefillValues: string[] = [];
  try {
    prefillValues = JSON.parse(prefillScript?.textContent ?? '[]') as string[];
  } catch {
    prefillValues = [];
  }

  if (!submitBtn || !submitLabel || !statusBox) return;
  if (form.dataset.ready) return; // already running; this module also starts itself, and two copies would send twice
  form.dataset.ready = 'true';

  let sending = false;

  const fieldEl = (name: FieldName): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null =>
    form.querySelector(`[name="${name}"]`);

  const errorEl = (name: FieldName): HTMLElement | null => form.querySelector(`[data-error-for="${name}"]`);

  const setError = (name: FieldName, message: string | null): void => {
    const control = fieldEl(name);
    const error = errorEl(name);
    const wrapper = control?.closest<HTMLElement>('.field');
    if (error) {
      if (message) {
        error.textContent = message;
        error.hidden = false;
      } else {
        error.textContent = '';
        error.hidden = true;
      }
    }
    if (control) {
      if (message) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }
    if (wrapper) wrapper.classList.toggle('is-invalid', Boolean(message));
  };

  const validateField = (name: FieldName): string | null => {
    const control = fieldEl(name);
    if (!control) return null;
    if (name === 'consent') {
      const checked = (control as HTMLInputElement).checked;
      return checked ? null : i18n.errors.consent;
    }
    const value = (control as HTMLInputElement).value.trim();

    switch (name) {
      case 'name':
        return value.length >= 2 ? null : i18n.errors.name;
      case 'company':
        return value.length >= 2 ? null : i18n.errors.company;
      case 'email':
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? null : i18n.errors.email;
      case 'phone': {
        if (!value) return null;
        const digits = value.replace(/\D/g, '');
        const validChars = /^[+()\d\s.\-]+$/.test(value);
        return validChars && digits.length >= 6 && digits.length <= 15 ? null : i18n.errors.phone;
      }
      case 'projectType': {
        const opts = Array.from((control as HTMLSelectElement).options).map((o) => o.value).filter(Boolean);
        return opts.includes(value) ? null : i18n.errors.projectType;
      }
      case 'budget': {
        const opts = Array.from((control as HTMLSelectElement).options).map((o) => o.value).filter(Boolean);
        return opts.includes(value) ? null : i18n.errors.budget;
      }
      case 'message':
        return value.length >= 20 ? null : i18n.errors.message;
      default:
        return null;
    }
  };

  const validateAll = (): FieldName[] => {
    const invalid: FieldName[] = [];
    FIELD_ORDER.forEach((name) => {
      const error = validateField(name);
      setError(name, error);
      if (error) invalid.push(name);
    });
    return invalid;
  };

  const hideStatus = (): void => {
    statusBox.hidden = true;
    statusBox.innerHTML = '';
    statusBox.className = 'form-status';
  };

  const showStatus = (kind: 'success' | 'error' | 'info', title: string, text: string, opts?: { mailtoHref?: string; hint?: string }): void => {
    statusBox.className = `form-status form-status--${kind}`;
    statusBox.innerHTML = '';

    const icon = document.createElement('span');
    icon.className = 'form-status__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = kind === 'success' ? '✓' : kind === 'error' ? '!' : '…';

    const body = document.createElement('div');
    body.className = 'form-status__body';

    const titleEl = document.createElement('p');
    titleEl.className = 'form-status__title';
    titleEl.textContent = title;
    body.append(titleEl);

    const textEl = document.createElement('p');
    textEl.className = 'form-status__text';
    textEl.textContent = text;
    body.append(textEl);

    if (opts?.mailtoHref) {
      const link = document.createElement('a');
      link.className = 'form-status__mailto';
      link.href = opts.mailtoHref;
      link.textContent = `${i18n.status.mailto} ↗`;
      body.append(link);
    }

    if (opts?.hint) {
      const hint = document.createElement('p');
      hint.className = 'form-status__hint';
      hint.textContent = opts.hint;
      body.append(hint);
    }

    statusBox.append(icon, body);
    statusBox.hidden = false;
    statusBox.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    statusBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const currentValues = () => {
    const get = (name: FieldName): string => {
      const el = fieldEl(name);
      if (!el) return '';
      if (name === 'consent') return (el as HTMLInputElement).checked ? 'yes' : 'no';
      return (el as HTMLInputElement).value.trim();
    };
    return {
      name: get('name'),
      company: get('company'),
      email: get('email'),
      phone: get('phone'),
      projectType: get('projectType'),
      budget: get('budget'),
      message: get('message'),
    };
  };

  const cs = i18n.lang === 'cs';

  const readable = () => {
    const v = currentValues();
    const budgetSelect = fieldEl('budget') as HTMLSelectElement | null;
    return {
      v,
      projectText: (projectSelect?.selectedOptions[0]?.textContent ?? v.projectType).trim(),
      budgetText: (budgetSelect?.selectedOptions[0]?.textContent ?? v.budget).trim(),
      subject: `MD KERN® — ${cs ? 'Poptávka projektu' : 'Project inquiry'}: ${v.name}${v.company ? ` (${v.company})` : ''}`,
    };
  };

  // Payload for Web3Forms: the labelled fields appear as-is in the e-mail.
  const buildWeb3FormsPayload = (accessKey: string): Record<string, string> => {
    const { v, projectText, budgetText, subject } = readable();
    return {
      access_key: accessKey,
      subject,
      from_name: 'Web MD KERN',
      replyto: v.email,
      botcheck: '',
      [cs ? 'Jméno' : 'Name']: v.name,
      [cs ? 'Firma' : 'Company']: v.company,
      'E-mail': v.email,
      [cs ? 'Telefon' : 'Phone']: v.phone || '—',
      [cs ? 'Typ projektu' : 'Project type']: projectText,
      [cs ? 'Rozpočet' : 'Budget']: budgetText,
      [cs ? 'Popis projektu' : 'Project description']: v.message,
      [cs ? 'Jazyk webu' : 'Site language']: i18n.lang.toUpperCase(),
    };
  };

  const buildMailto = (): string => {
    const { v, projectText, budgetText, subject } = readable();
    const email = (getRuntimeConfig().contactEmail ?? 'contact@mdkern.com').trim();
    const lines = [
      `${i18n.lang === 'cs' ? 'Jméno' : 'Name'}: ${v.name}`,
      `${i18n.lang === 'cs' ? 'Firma' : 'Company'}: ${v.company}`,
      `E-mail: ${v.email}`,
      v.phone ? `${i18n.lang === 'cs' ? 'Telefon' : 'Phone'}: ${v.phone}` : '',
      `${i18n.lang === 'cs' ? 'Typ projektu' : 'Project type'}: ${projectText}`,
      `${i18n.lang === 'cs' ? 'Rozpočet' : 'Budget'}: ${budgetText}`,
      '',
      `${i18n.lang === 'cs' ? 'Zpráva' : 'Message'}:`,
      v.message,
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
    const body = lines.join('\n');
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  // Clear errors as the user fixes them
  FIELD_ORDER.forEach((name) => {
    const control = fieldEl(name);
    if (!control) return;
    const evt = control instanceof HTMLSelectElement || control.type === 'checkbox' ? 'change' : 'input';
    control.addEventListener(evt, () => {
      if (control.getAttribute('aria-invalid') === 'true') {
        setError(name, validateField(name));
      }
    });
  });

  // Prefill support: ?project=... and home page CTA data-prefill
  const applyPrefill = (value: string | null | undefined): void => {
    if (!value || !projectSelect) return;
    if (!prefillValues.includes(value)) return;
    projectSelect.value = value;
    setError('projectType', null);
  };

  try {
    const params = new URLSearchParams(location.search);
    applyPrefill(params.get('project'));
  } catch {
    /* ignore */
  }

  window.addEventListener('kern:prefill', (event) => {
    const detail = (event as CustomEvent<string>).detail;
    applyPrefill(detail);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;

    hideStatus();

    // Honeypot: nothing is sent. A person whose browser filled the hidden field in still gets the way by e-mail.
    const honeypot = form.querySelector<HTMLInputElement>('input[name="website"]');
    if (honeypot && honeypot.value.trim() !== '') {
      showStatus('error', i18n.status.errorTitle, i18n.status.rejected, { mailtoHref: buildMailto() });
      return;
    }

    const invalid = validateAll();
    if (invalid.length) {
      showStatus('error', i18n.errors.summary, '');
      statusBox.classList.add('form-status--compact');
      const first = fieldEl(invalid[0]);
      first?.focus({ preventScroll: false });
      first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }

    const v = currentValues();
    const config = getRuntimeConfig();
    const web3formsKey = (config.web3formsKey ?? '').trim();
    const useWeb3Forms = web3formsKey !== '';
    const endpoint = useWeb3Forms ? WEB3FORMS_ENDPOINT : (config.contactEndpoint ?? '').trim();

    if (!endpoint) {
      showStatus('error', i18n.status.errorTitle, i18n.status.notConfigured, {
        mailtoHref: buildMailto(),
        hint: i18n.status.configHint,
      });
      return;
    }

    const payload = useWeb3Forms
      ? buildWeb3FormsPayload(web3formsKey)
      : {
          ...v,
          consent: true,
          website: '',
          lang: i18n.lang,
        };

    sending = true;
    submitBtn.disabled = true;
    submitLabel.textContent = i18n.submitting;
    form.setAttribute('aria-busy', 'true');
    showStatus('info', i18n.status.sending, '');

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      // server.mjs answers { ok: true }, Web3Forms answers { success: true }.
      let data: { ok?: boolean; success?: boolean; code?: string } | null = null;
      try {
        data = (await response.json()) as { ok?: boolean; success?: boolean; code?: string };
      } catch {
        data = null;
      }
      window.clearTimeout(timeout);

      if (response.ok && (data?.ok === true || data?.success === true)) {
        showStatus('success', i18n.status.successTitle, i18n.status.successText);
        form.reset();
        FIELD_ORDER.forEach((name) => setError(name, null));
      } else if (data?.code === 'not_configured') {
        showStatus('error', i18n.status.errorTitle, i18n.status.notConfigured, {
          mailtoHref: buildMailto(),
          hint: i18n.status.configHint,
        });
      } else if (data?.code === 'rate_limited') {
        showStatus('error', i18n.status.errorTitle, i18n.status.rejected, {
          mailtoHref: buildMailto(),
        });
      } else {
        showStatus('error', i18n.status.errorTitle, i18n.status.rejected, {
          mailtoHref: buildMailto(),
        });
      }
    } catch {
      window.clearTimeout(timeout);
      showStatus('error', i18n.status.errorTitle, i18n.status.unavailable, {
        mailtoHref: buildMailto(),
      });
    } finally {
      sending = false;
      submitBtn.disabled = false;
      submitLabel.textContent = i18n.submit;
      form.removeAttribute('aria-busy');
    }
  });
}

export function initContactForms(): void {
  document.querySelectorAll<HTMLFormElement>('[data-contact-form]').forEach(setupContactForm);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initContactForms, { once: true });
} else {
  initContactForms();
}
