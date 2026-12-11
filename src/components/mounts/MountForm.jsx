import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import MountModelPool from '@/components/mounts/MountModelPool';
import MountSeats from '@/components/mounts/MountSeats';
import { MOUNT_CLASSES, getField, mountClass, setField } from '@/components/mounts/descrMountCodec';

function Field({ label, value, onChange, placeholder, hint }) {
  return (
    <label className="block">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <input
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        inputMode="text"
        className="mt-0.5 w-full bg-muted/40 border border-border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none focus:border-primary/60"
      />
      {hint && <span className="text-[9px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Section({ title, children }) {
  return (
    <div className="space-y-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

export default function MountForm({ mount, modeldb, issues = [], preserved = [], onChange, onRename }) {
  const cls = mountClass(mount);
  const field = key => getField(mount, key);
  const set = (key, value) => onChange(draft => setField(draft, key, value));
  const clamps = field('clamp_riders') !== '' && !['false', '0'].includes(field('clamp_riders').toLowerCase());

  const toggleClamp = () => onChange(draft => {
    setField(draft, 'clamp_riders', clamps ? '' : 'true');
    draft.entries = draft.entries.filter(entry => !(entry.kind === 'raw' && /^clamp_riders\b/i.test(entry.text.trim())));
  });

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Field label="Type (mount id)" value={mount.name} onChange={onRename} placeholder="heavy horse" />
        <label className="block">
          <span className="text-[10px] text-muted-foreground">Class</span>
          <select
            value={cls}
            onChange={event => set('class', event.target.value)}
            className="mt-0.5 w-full bg-muted/40 border border-border rounded px-2 py-1 text-[11px] text-foreground focus:outline-none focus:border-primary/60"
          >
            {!MOUNT_CLASSES.includes(cls) && <option value={cls}>{cls || '— pick a class —'}</option>}
            {MOUNT_CLASSES.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>

      <MountModelPool mount={mount} modeldb={modeldb} onChange={onChange} />

      <Section title="Size and physics">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <Field label="radius" value={field('radius')} onChange={value => set('radius', value)} placeholder="1.5" />
          <Field label="height" value={field('height')} onChange={value => set('height', value)} placeholder="2.0" />
          <Field label="mass" value={field('mass')} onChange={value => set('mass', value)} placeholder="1.0" />
          <Field label="bouyancy_offset" value={field('bouyancy_offset')} onChange={value => set('bouyancy_offset', value)} placeholder="1.0" />
          <Field label="min_width" value={field('min_width')} onChange={value => set('min_width', value)} placeholder="1.0" />
          <Field label="max_width" value={field('max_width')} onChange={value => set('max_width', value)} placeholder="1.0" />
          <Field label="min_height" value={field('min_height')} onChange={value => set('min_height', value)} placeholder="1.0" />
          <Field label="max_height" value={field('max_height')} onChange={value => set('max_height', value)} placeholder="1.0" />
        </div>
      </Section>

      {(cls === 'horse' || cls === 'camel') && (
        <Section title="Rider and banner">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Field label="y_offset" value={field('y_offset')} onChange={value => set('y_offset', value)} placeholder="0.0" />
            <Field label="x_radius" value={field('x_radius')} onChange={value => set('x_radius', value)} placeholder="0.0" />
            <Field label="banner_height" value={field('banner_height')} onChange={value => set('banner_height', value)} placeholder="1.0" />
            <Field label="banner_width" value={field('banner_width')} onChange={value => set('banner_width', value)} placeholder="0.5" />
          </div>
        </Section>
      )}

      {cls === 'elephant' && (
        <Section title="Elephant">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Field label="tusk_z" value={field('tusk_z')} onChange={value => set('tusk_z', value)} placeholder="2.5" />
            <Field label="tusk_radius" value={field('tusk_radius')} onChange={value => set('tusk_radius', value)} placeholder="0.75" />
            <Field label="riders (1-127)" value={field('riders')} onChange={value => set('riders', value)} placeholder="3" />
          </div>
        </Section>
      )}

      {(cls === 'chariot' || cls === 'scorpion cart') && (
        <Section title="Chariot">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            <Field label="riders" value={field('riders')} onChange={value => set('riders', value)} placeholder="1" />
            <Field label="chariot_main_model" value={field('chariot_main_model')} onChange={value => set('chariot_main_model', value)} placeholder="scythed_chariot" />
            <Field label="chariot_main_radius" value={field('chariot_main_radius')} onChange={value => set('chariot_main_radius', value)} placeholder="1.2" />
          </div>
        </Section>
      )}

      <MountSeats mount={mount} mountClassValue={cls} onChange={onChange} />

      <Section title="REx extras">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 items-end">
          <Field
            label="water_trail_effect"
            value={field('water_trail_effect')}
            onChange={value => set('water_trail_effect', value)}
            placeholder="horse_water_trail"
            hint="Effect set in descr_water_effects_ex.txt"
          />
          <label className="flex items-center gap-2 pb-1.5">
            <input type="checkbox" checked={clamps} onChange={toggleClamp} className="accent-primary" />
            <span className="text-[11px] text-foreground">clamp_riders — riders tilt with the mount</span>
          </label>
        </div>
      </Section>

      {issues.length > 0 && (
        <Section title="Checks">
          <div className="space-y-1">
            {issues.map((issue, index) => (
              <div key={index} className={`flex items-start gap-1.5 text-[10px] ${issue.level === 'error' ? 'text-destructive' : 'text-amber-500'}`}>
                {issue.level === 'error' ? <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> : <Info className="w-3 h-3 mt-0.5 shrink-0" />}
                <span>{issue.text}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {preserved.length > 0 && (
        <Section title="Lines kept as they are">
          <pre className="text-[10px] font-mono text-muted-foreground bg-muted/20 border border-border rounded p-2 overflow-x-auto whitespace-pre-wrap">
            {preserved.join('\n')}
          </pre>
        </Section>
      )}
    </div>
  );
}