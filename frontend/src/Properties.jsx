import { footprints } from './Furniture.jsx'
import { wallGeom, withGeom } from './walls.js'
import { ColorField, NumField, Section, Slider } from './ui.jsx'

const deg = (rad) => ((((rad * 180) / Math.PI) % 360) + 360) % 360

function WallProperties({ wall, scene, onChange, onDelete }) {
  const g = wallGeom(wall)
  const change = (fn, key) => onChange((w) => fn(w), key)
  return (
    <>
      <Section title="Wall">
        <NumField label="Length" unit="m" value={g.length} min={0.1} max={200} step={0.05} onCommit={(v) => change((w) => withGeom(w, { length: v }), 'len')} />
        <NumField label="Angle" unit="°" value={deg(g.angle)} min={0} max={360} step={5} onCommit={(v) => change((w) => withGeom(w, { angleDeg: v }), 'ang')} />
        <NumField label="Thickness" unit="m" value={wall.thickness ?? 0.15} min={0.05} max={1} step={0.01} onCommit={(v) => change((w) => ({ ...w, thickness: v }), 'thick')} />
        <NumField label="Height" unit="m" value={wall.height ?? scene.height} min={0.5} max={8} step={0.1} onCommit={(v) => change((w) => ({ ...w, height: v }), 'h')} />
      </Section>
      <Section title="Position">
        <NumField label="Centre X" unit="m" value={g.cx} step={0.05} onCommit={(v) => change((w) => withGeom(w, { cx: v }), 'cx')} />
        <NumField label="Centre Z" unit="m" value={g.cz} step={0.05} onCommit={(v) => change((w) => withGeom(w, { cz: v }), 'cz')} />
      </Section>
      <Section title="Appearance">
        <ColorField label="Colour" value={wall.color ?? scene.wallColor} onChange={(v) => change((w) => ({ ...w, color: v }), 'color')} />
        <button className="btn" onClick={() => change((w) => { const { color, height, ...rest } = w; return rest })}>Use room colour and height</button>
      </Section>
      <div className="panel-actions">
        <button className="btn danger wide" onClick={onDelete}>Delete wall</button>
      </div>
    </>
  )
}

function ItemProperties({ item, onChange, onDuplicate, onDelete }) {
  const fp = footprints.get(item.id)
  const k = item.scale
  const ch = (patch, key) => onChange(patch, key)
  return (
    <>
      <Section title="Furniture">
        <div className="readout"><span>Model</span><b title={item.name}>{item.name ?? item.type}</b></div>
        {fp && (
          <div className="readout">
            <span>Size</span>
            <b>{(fp.hx * 2 * k).toFixed(2)} × {(fp.hz * 2 * k).toFixed(2)} × {(fp.height * k).toFixed(2)} m</b>
          </div>
        )}
      </Section>
      <Section title="Position">
        <NumField label="X" unit="m" value={item.x} step={0.05} onCommit={(v) => ch({ x: v }, `x-${item.id}`)} />
        <NumField label="Z" unit="m" value={item.z} step={0.05} onCommit={(v) => ch({ z: v }, `z-${item.id}`)} />
      </Section>
      <Section title="Rotation and scale">
        <Slider label="Rotate" value={item.rotation} min={0} max={360} step={5} onChange={(v) => ch({ rotation: v }, `rot-${item.id}`)} format={(v) => `${v}°`} />
        <Slider label="Scale" value={item.scale} min={0.2} max={3} step={0.05} onChange={(v) => ch({ scale: v }, `sc-${item.id}`)} format={(v) => `${v.toFixed(2)}×`} />
      </Section>
      <Section title="Colour">
        <label className="field check">
          <input type="checkbox" checked={!!item.tint} onChange={(e) => ch({ tint: e.target.checked ? '#c9b29b' : undefined })} />
          <span>Tint the model</span>
        </label>
        {item.tint && <ColorField label="Tint colour" value={item.tint} onChange={(v) => ch({ tint: v }, `tint-${item.id}`)} />}
        <p className="hint">A tint is multiplied with the model's own colours, so light tints work best.</p>
      </Section>
      <div className="panel-actions row">
        <button className="btn" onClick={onDuplicate}>Duplicate</button>
        <button className="btn danger" onClick={onDelete}>Remove</button>
      </div>
    </>
  )
}

export default function Properties({ scene, walking, wall, item, onWallChange, onItemChange, onDelete, onDuplicateItem }) {
  if (walking) {
    return (
      <aside className="panel right">
        <Section title="Walkthrough controls">
          <ul className="help">
            <li><b>W A S D</b> or arrow keys: move</li>
            <li><b>Mouse</b>: look around</li>
            <li><b>Shift</b>: walk faster</li>
            <li><b>Esc</b>: release the mouse</li>
          </ul>
          <p className="hint">Walls and furniture block you. Editing is switched off until you return to Edit mode.</p>
        </Section>
      </aside>
    )
  }
  return (
    <aside className="panel right">
      {wall && <WallProperties wall={wall} scene={scene} onChange={onWallChange} onDelete={onDelete} />}
      {item && <ItemProperties item={item} onChange={onItemChange} onDuplicate={onDuplicateItem} onDelete={onDelete} />}
      {!wall && !item && (
        <Section title="Properties">
          <p className="hint">Select a wall or a piece of furniture to edit its position, size, rotation and colour.</p>
          <div className="readout"><span>Walls</span><b>{scene.walls.length}</b></div>
          <div className="readout"><span>Furniture</span><b>{scene.items.length}</b></div>
          <div className="readout"><span>Floor</span><b>{scene.width} × {scene.depth} m</b></div>
          <p className="hint">Shortcuts: Ctrl+Z undo, Ctrl+Y redo, Ctrl+S save, Delete removes the selection, Esc cancels.</p>
        </Section>
      )}
    </aside>
  )
}
