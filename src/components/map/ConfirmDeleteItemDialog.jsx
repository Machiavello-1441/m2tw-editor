import React from 'react';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog';

const LABELS = {
  settlement: 'settlement',
  resource: 'resource',
  fortification: 'fort / watchtower',
  character: 'character',
};

export default function ConfirmDeleteItemDialog({ item, onCancel, onConfirm }) {
  const label = LABELS[item?.category] || 'item';
  const name = item?.name || item?.type || item?.region || '';
  const pos = item?.x != null ? ` at x:${item.x} y:${item.y}` : '';
  return (
    <AlertDialog open={!!item} onOpenChange={open => { if (!open) onCancel(); }}>
      <AlertDialogContent className="bg-slate-900 border-slate-700 text-slate-200">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this {label}?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-400">
            {name ? `“${name}”${pos}` : `This ${label}${pos}`} is removed from descr_strat.txt when you save. Deleting it cannot be undone afterwards.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700 hover:text-slate-100">Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 text-white hover:bg-red-500">Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}