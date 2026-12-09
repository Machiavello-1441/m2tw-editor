import React, { useCallback, useEffect, useState } from 'react';
import { CloudUpload, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const CONNECTOR_ID = '6a44eaca88b0c5609fcdc001';
// Mirrors the backend cap: 75 MB of binary is 100 MB of base64.
const MAX_BYTES = 75 * 1024 * 1024;

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('The zip archive could not be read.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Uploads a built zip to the signed-in user's own Google Drive. Each user
 * connects their own account, so files land in that user's Drive only.
 */
export default function DriveUploadCard({ buildBlob, fileName, folderName, disabled }) {
  const [connected, setConnected] = useState(null); // null while checking
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // { error } or { link, name }

  // The backend call doubles as the connection check.
  const checkConnection = useCallback(async () => {
    try {
      const res = await base44.functions.invoke('uploadToDrive', { checkOnly: true });
      setConnected(res.data?.connected !== false);
    } catch {
      setConnected(false);
    }
  }, []);

  useEffect(() => {
    base44.auth.isAuthenticated()
      .then(authed => (authed ? checkConnection() : setConnected(false)))
      .catch(() => setConnected(false));
  }, [checkConnection]);

  const connect = async () => {
    const url = await base44.connectors.connectAppUser(CONNECTOR_ID);
    const popup = window.open(url, '_blank', 'width=600,height=700');
    // OAuth finishes in a popup; re-check once it closes.
    const timer = setInterval(() => {
      if (!popup || popup.closed) {
        clearInterval(timer);
        checkConnection();
      }
    }, 500);
  };

  const disconnect = async () => {
    await base44.connectors.disconnectAppUser(CONNECTOR_ID);
    setConnected(false);
    setStatus(null);
  };

  const upload = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const blob = await buildBlob();
      if (blob.size > MAX_BYTES) {
        setStatus({ error: `The archive is ${(blob.size / 1048576).toFixed(1)} MB, above the 75 MB Drive upload limit.` });
        return;
      }
      const res = await base44.functions.invoke('uploadToDrive', {
        fileName,
        fileBase64: await blobToBase64(blob),
      });
      if (res.data?.error) setStatus({ error: res.data.error });
      else setStatus({ link: res.data.webViewLink, name: res.data.fileName });
    } catch (e) {
      setStatus({ error: e.message || 'Upload failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <CloudUpload className="w-4 h-4 text-primary" /> Save to Google Drive
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0 space-y-2">
        <p className="text-[11px] text-muted-foreground">
          Uploads the zip to your own Drive account, so you can download it on another PC and drop the{' '}
          <code className="bg-accent px-1 rounded font-mono">{folderName}/</code> folder into{' '}
          <code className="bg-accent px-1 rounded font-mono">mods/</code>.
        </p>

        {connected === null && <p className="text-[11px] text-muted-foreground">Checking Drive connection…</p>}

        {connected === false && (
          <Button variant="outline" className="w-full h-9 text-xs gap-2" onClick={connect}>
            <CloudUpload className="w-4 h-4" /> Connect Google Drive
          </Button>
        )}

        {connected && (
          <div className="space-y-2">
            <Button className="w-full h-9 text-xs gap-2" onClick={upload} disabled={disabled || busy}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
              {busy ? 'Building and uploading…' : 'Upload zip to Drive'}
            </Button>
            <div className="flex items-center gap-2 text-[10px] text-green-400">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1">Drive connected</span>
              <button onClick={disconnect} className="text-muted-foreground hover:text-destructive transition-colors">
                Disconnect
              </button>
            </div>
          </div>
        )}

        {status?.error && <p role="alert" className="text-[11px] text-destructive whitespace-pre-wrap">{status.error}</p>}
        {status?.link && (
          <a href={status.link} target="_blank" rel="noreferrer"
            className="flex items-center gap-1.5 text-[11px] text-primary hover:underline">
            <ExternalLink className="w-3.5 h-3.5 shrink-0" /> {status.name} is in your Drive
          </a>
        )}
      </CardContent>
    </Card>
  );
}