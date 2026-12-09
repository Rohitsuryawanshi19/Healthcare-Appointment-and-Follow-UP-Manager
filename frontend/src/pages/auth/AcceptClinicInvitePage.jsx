import React, { useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { authService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import { useToast } from '../../components/ui/Toast';

export default function AcceptClinicInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { checkAuth } = useAuth();
  const { toast } = useToast();

  const [token, setToken] = useState(searchParams.get('token') || '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await authService.acceptClinicInvitation({
        token: token.trim(),
        name: name.trim() || undefined,
        password: password || undefined,
        phone: phone.trim() || undefined,
      });
      if (checkAuth) await checkAuth();
      toast({ title: 'Invitation Accepted', description: res.message, variant: 'success' });
      const role = res?.data?.user?.role;
      navigate(role === 'receptionist' ? '/reception/dashboard' : role === 'doctor' ? '/doctor/dashboard' : '/admin/dashboard');
    } catch (err) {
      setError(err.message || 'Unable to activate clinic invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-700" /> Activate Clinic Staff Invitation
          </CardTitle>
          <CardDescription>
            Staff and receptionist onboarding requires an administrator-issued single-use invitation token.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            {error && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800">{error}</div>
            )}
            <div>
              <Label htmlFor="invite-token">Invitation Token</Label>
              <Input
                id="invite-token"
                required
                placeholder="Paste single-use clinic invitation token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="invite-name">Full Name (New Account)</Label>
              <Input
                id="invite-name"
                placeholder="e.g. Priya Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="invite-password">Password</Label>
              <Input
                id="invite-password"
                type="password"
                required
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="invite-phone">Phone (Optional)</Label>
              <Input
                id="invite-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" isLoading={submitting} rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
              Activate Clinic Access
            </Button>
            <p className="text-center text-slate-500 pt-1">
              Already active? <Link to="/auth/login" className="text-teal-700 font-semibold">Sign in</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
