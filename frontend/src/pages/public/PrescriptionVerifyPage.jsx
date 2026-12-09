import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, ArrowLeft } from 'lucide-react';
import { doctorService } from '../../services/doctorService';
import { ASSETS } from '../../assets/assetManifest';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/ui/LoadingState';

export default function PrescriptionVerifyPage() {
  const { code } = useParams();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    doctorService
      .verifyPrescriptionCode(code)
      .then((res) => setResult(res.data))
      .catch((err) => setError(err.message || 'Verification code not found.'))
      .finally(() => setLoading(false));
  }, [code]);

  if (loading) {
    return <LoadingState label="Verifying CareFlow prescription authenticity..." />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="max-w-lg w-full">
        <CardHeader className="space-y-3 border-b border-slate-100">
          <img src={ASSETS.PRESCRIPTION_LOGO} alt="CareFlow Clinical E-Prescription" className="h-9 object-contain object-left" />
          <CardTitle className="text-base">Electronic Prescription Verification</CardTitle>
        </CardHeader>
        <CardContent className="p-5 space-y-4 text-xs">
          {error || !result ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" /> Unverified Code ({code})
              </p>
              <p>{error || 'No approved CareFlow prescription matched this verification code.'}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-950 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    {result.valid ? 'Verified Approved Prescription' : 'Prescription Amended (Re-approval Pending)'}
                  </span>
                  <Badge variant={result.valid ? 'success' : 'warning'}>v{result.version}</Badge>
                </div>
                <p>Verification Code: <span className="font-mono font-semibold">{code}</span></p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 space-y-1.5 text-slate-700">
                <p><span className="font-semibold">Prescriber:</span> Dr. {result.prescriberName} {result.qualification ? `(${result.qualification})` : ''}</p>
                <p><span className="font-semibold">Specialty:</span> {result.specialization || 'General Practice'}</p>
                <p><span className="font-semibold">Registration Number:</span> {result.registrationNumber} ({result.registrationCouncil})</p>
                <p><span className="font-semibold">Issued At:</span> {result.issuedAt ? new Date(result.issuedAt).toLocaleString() : '—'}</p>
                <p><span className="font-semibold">Order Digest Prefix:</span> <span className="font-mono">{result.digestPrefix}</span></p>
              </div>

              <p className="text-[11px] text-slate-500">{result.disclosure}</p>
            </div>
          )}

          <Link to="/">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Return to CareFlow
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
