import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Label } from '../ui/Label';
import { familyService } from '../../services/familyService';

export function AddFamilyMemberDialog({ open, onOpenChange, onSuccess }) {
  const [name, setName] = useState('');
  const [relationshipType, setRelationshipType] = useState('child_dependent');
  const [authorityRole, setAuthorityRole] = useState('legal_guardian');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [sexAtBirth, setSexAtBirth] = useState('');
  const [bloodGroupValue, setBloodGroupValue] = useState('');
  const [allergiesText, setAllergiesText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const knownAllergies = allergiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await familyService.addDependent({
        name: name.trim(),
        relationshipType,
        authorityRole,
        ...(dateOfBirth ? { dateOfBirth } : {}),
        sexAtBirth,
        bloodGroupValue,
        knownAllergies,
      });

      setName('');
      setDateOfBirth('');
      setAllergiesText('');
      onOpenChange(false);
      onSuccess?.(res.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not create dependent profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Managed Dependent Profile</DialogTitle>
          <DialogDescription>
            Create a separate profile for a child or dependent under your legal guardianship or authorized representative authority. Adults with their own accounts must be invited explicitly.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="dep-name">Full Name</Label>
            <Input
              id="dep-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Leo Johnson"
              required
              minLength={2}
              maxLength={50}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="dep-rel">Relationship</Label>
              <select
                id="dep-rel"
                value={relationshipType}
                onChange={(e) => setRelationshipType(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="child_dependent">Child / Minor Dependent</option>
                <option value="parent">Dependent Parent</option>
                <option value="spouse">Spouse / Partner (Authorized)</option>
                <option value="other">Other Dependent</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dep-authority">Authority Basis</Label>
              <select
                id="dep-authority"
                value={authorityRole}
                onChange={(e) => setAuthorityRole(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="legal_guardian">Legal Guardian</option>
                <option value="authorized_representative">Authorized Representative</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="dep-dob">Date of Birth (Optional)</Label>
              <Input
                id="dep-dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dep-sex">Sex at Birth (Optional)</Label>
              <select
                id="dep-sex"
                value={sexAtBirth}
                onChange={(e) => setSexAtBirth(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="">Not specified</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="intersex">Intersex</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dep-bg">Blood Group (Optional)</Label>
              <select
                id="dep-bg"
                value={bloodGroupValue}
                onChange={(e) => setBloodGroupValue(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="">Unverified / Unknown</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dep-allergies">Known Allergies (Optional, comma-separated)</Label>
            <Input
              id="dep-allergies"
              value={allergiesText}
              onChange={(e) => setAllergiesText(e.target.value)}
              placeholder="e.g., Peanuts, Amoxicillin"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={submitting}>
              Create Dependent Profile
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
