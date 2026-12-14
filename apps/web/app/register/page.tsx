import { AuthForm } from '../../src/features/auth/auth-form';
import { LanguageToggle } from '../language-toggle';
import { ThemeToggle } from '../theme-toggle';

export default function RegisterPage() {
  return (
    <main className="ms-auth-page">
      <header className="ms-auth-page__topbar">
        <a href="/" className="ms-auth-page__brand">
          <img alt="" aria-hidden="true" className="ms-auth-page__logo" src="/maxsocial-icon.png" />
          <span>MaxSocial</span>
        </a>
        <div className="ms-auth-page__actions">
          <LanguageToggle compact />
          <ThemeToggle compact />
        </div>
      </header>
      <AuthForm mode="register" />
    </main>
  );
}
