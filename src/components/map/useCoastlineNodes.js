import { useReducer } from 'react';

const empty = { points: [], closed: false, selected: null };
const initial = { shape: empty, history: [], grouping: false, captured: false };
function reduce(state, action) {
  const { shape } = state;
  if (action.type === 'reset') return initial;
  if (action.type === 'begin') return { ...state, grouping: true, captured: false };
  if (action.type === 'end') return { ...state, grouping: false, captured: false };
  if (action.type === 'select') return { ...state, shape: { ...shape, selected: action.index } };
  if (action.type === 'undo') return state.history.length ? { ...initial, shape: state.history[state.history.length - 1], history: state.history.slice(0, -1) } : state;
  let next = shape;
  if (action.type === 'add' && !shape.closed) next = { ...shape, points: [...shape.points, action.point], selected: shape.points.length };
  if (action.type === 'move') next = { ...shape, points: shape.points.map((p, i) => i === action.index ? action.point : p) };
  if (action.type === 'insert') next = { ...shape, points: [...shape.points.slice(0, action.index), action.point, ...shape.points.slice(action.index)], selected: action.index };
  if (action.type === 'delete' && action.index != null) {
    const points = shape.points.filter((_, i) => i !== action.index);
    next = { points, closed: shape.closed && points.length >= 3, selected: points.length ? Math.min(action.index, points.length - 1) : null };
  }
  if (action.type === 'close' && !shape.closed && shape.points.length >= 3) next = { ...shape, closed: true };
  if (action.type === 'open' && shape.closed) next = { ...shape, closed: false };
  if (action.type === 'clear') next = empty;
  if (action.type === 'load') next = { points: action.path.points, closed: action.path.closed, selected: null };
  if (next === shape) return state;
  const history = state.grouping && state.captured ? state.history : [...state.history.slice(-99), shape];
  return { ...state, shape: next, history, captured: state.grouping };
}

export default function useCoastlineNodes() {
  const [state, dispatch] = useReducer(reduce, initial);
  return {
    ...state.shape, canUndo: state.history.length > 0,
    reset: () => dispatch({ type: 'reset' }),
    beginEdit: () => dispatch({ type: 'begin' }), endEdit: () => dispatch({ type: 'end' }),
    selectPoint: index => dispatch({ type: 'select', index }),
    addPoint: point => dispatch({ type: 'add', point }),
    movePoint: (index, point) => dispatch({ type: 'move', index, point }),
    insertPoint: (index, point) => dispatch({ type: 'insert', index, point }),
    deletePoint: index => dispatch({ type: 'delete', index: index ?? state.shape.selected }),
    closePath: () => dispatch({ type: 'close' }), openPath: () => dispatch({ type: 'open' }),
    undoPoint: () => dispatch({ type: 'undo' }), clear: () => dispatch({ type: 'clear' }),
    loadPath: path => dispatch({ type: 'load', path }),
  };
}