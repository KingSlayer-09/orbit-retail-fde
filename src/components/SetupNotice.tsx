import { supabaseUrl } from "../lib/supabase";

export function SetupNotice() {
  return (
    <section className="max-w-xl mx-auto py-12 sm:py-16">
      <div className="bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Connect your Supabase project
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            To enable accounts and cloud ticket storage, complete these two one-time setup steps for your project:
          </p>
        </div>

        <ol className="space-y-4 text-sm text-ink-secondary list-decimal list-inside">
          <li className="leading-relaxed">
            <span className="font-semibold text-ink">Create the database tables:</span>{" "}
            Open the SQL Editor in your Supabase dashboard, paste the contents of{" "}
            <code className="font-mono text-xs bg-subtle px-1.5 py-0.5 rounded text-ink">
              supabase/schema.sql
            </code>
            , and run it. This creates <code className="font-mono text-xs text-ink">profiles</code>,{" "}
            <code className="font-mono text-xs text-ink">tickets</code>, and{" "}
            <code className="font-mono text-xs text-ink">messages</code> with strict Row Level Security and assigns the admin role to{" "}
            <code className="font-mono text-xs text-ink">admin@gmail.com</code>.
          </li>
          <li className="leading-relaxed">
            <span className="font-semibold text-ink">Add your environment variables:</span>{" "}
            Copy your public <strong>anon / publishable key</strong> from Supabase{" "}
            <strong>Settings → API</strong> and add it as{" "}
            <code className="font-mono text-xs bg-subtle px-1.5 py-0.5 rounded text-ink">
              VITE_SUPABASE_ANON_KEY
            </code>{" "}
            in your host&apos;s settings (Vercel{" "}
            <strong>Settings → Environment Variables</strong> or AI Studio&apos;s Secrets panel), then redeploy. Never use your{" "}
            <code className="font-mono text-xs text-ink">service_role</code> key in browser settings.
          </li>
        </ol>

        <div className="pt-4 border-t border-line text-xs text-ink-muted">
          Target project URL:{" "}
          <span className="font-mono text-ink-secondary break-all">{supabaseUrl}</span>
        </div>
      </div>
    </section>
  );
}
