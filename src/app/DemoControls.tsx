// ÚNICO lugar fuera de src/data que conoce al MockClient: el conmutador de demostración
// (rol, MFA, superadmin). Con un cliente real este componente no se renderiza.
import { useClient, useSession } from './context';
import type { MockClient } from '../data/mock/mock-client';
import type { OrgRole } from '../data/types';
import { es, roleLabel } from '../i18n/es';

export function DemoControls() {
  const client = useClient();
  const { session } = useSession();
  if (client.kind !== 'mock' || !session) return null;
  const mock = client as MockClient;
  const { role, aal, platformAdmin } = mock.demo;
  return (
    <fieldset className="demo-controls">
      <legend>{es.header.demoControls}</legend>
      <label className="field"><span>{es.demo.role}</span>
        <select value={role} onChange={(e) => mock.setDemo({ role: e.target.value as OrgRole })}>
          {(['admin', 'operator', 'auditor'] as OrgRole[]).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={aal === 'aal2'} onChange={(e) => mock.setDemo({ aal: e.target.checked ? 'aal2' : 'aal1' })} />{es.demo.mfa}</label>
      <label className="check"><input type="checkbox" checked={platformAdmin} onChange={(e) => mock.setDemo({ platformAdmin: e.target.checked })} />{es.demo.platform}</label>
      <p className="muted small">{es.demo.note}</p>
    </fieldset>
  );
}
