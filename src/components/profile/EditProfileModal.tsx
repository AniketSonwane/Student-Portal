import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Info,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { Student } from '../../types/auth';
import { ChangeRequest } from '../../types/admin';
import { adminSheetService } from '../../services/adminSheetService';
import { activityService } from '../../services/activityService';

interface EditProfileModalProps {
  isOpen: boolean;
  user: Student | null;
  onClose: () => void;
  onSubmitted: (created: ChangeRequest[]) => void;
}

const cleanInput = (val?: string | number | null): string => {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  return s.toUpperCase() === 'NA' || s === '-' ? '' : s;
};

interface EditableFieldDef {
  key: string;
  fieldName: string;
  originalValue: string;
  currentValue: string;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = React.memo(
  ({ isOpen, user, onClose, onSubmitted }) => {
    const [name, setName] = useState('');
    const [gender, setGender] = useState('');
    const [dob, setDob] = useState('');
    const [age, setAge] = useState('');
    const [bloodGroup, setBloodGroup] = useState('');
    const [category, setCategory] = useState('');
    const [pob, setPob] = useState('');
    const [personalEmail, setPersonalEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [github, setGithub] = useState('');
    const [linkedin, setLinkedin] = useState('');
    const [leetcode, setLeetcode] = useState('');
    const [instagram, setInstagram] = useState('');
    const [reason, setReason] = useState('');

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
      if (isOpen && user) {
        setName(cleanInput(user.name));
        setGender(cleanInput(user.gender));
        setDob(cleanInput(user.dob));
        setAge(cleanInput(user.age));
        setBloodGroup(cleanInput(user.blood_group));
        setCategory(cleanInput(user.category));
        setPob(cleanInput(user.pob || user.address));
        setPersonalEmail(cleanInput(user.personal_email));
        setPhone(cleanInput(user.phone));
        setGithub(cleanInput(user.socials?.github));
        setLinkedin(cleanInput(user.socials?.linkedin));
        setLeetcode(cleanInput(user.socials?.leetcode));
        setInstagram(cleanInput(user.socials?.instagram));
        setReason('');
        setErrorMsg(null);
      }
    }, [isOpen, user]);

    useEffect(() => {
      if (!isOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    const changedFields = useMemo(() => {
      if (!user) return [];
      const defs: EditableFieldDef[] = [
        { key: 'name', fieldName: 'Name', originalValue: cleanInput(user.name), currentValue: name.trim() },
        { key: 'gender', fieldName: 'Gender', originalValue: cleanInput(user.gender), currentValue: gender.trim() },
        { key: 'dob', fieldName: 'DOB', originalValue: cleanInput(user.dob), currentValue: dob.trim() },
        { key: 'age', fieldName: 'Age', originalValue: cleanInput(user.age), currentValue: age.trim() },
        { key: 'blood_group', fieldName: 'Blood Group', originalValue: cleanInput(user.blood_group), currentValue: bloodGroup.trim() },
        { key: 'category', fieldName: 'Category', originalValue: cleanInput(user.category), currentValue: category.trim() },
        { key: 'pob', fieldName: 'POB / Address', originalValue: cleanInput(user.pob || user.address), currentValue: pob.trim() },
        { key: 'personal_email', fieldName: 'Personal Email', originalValue: cleanInput(user.personal_email), currentValue: personalEmail.trim() },
        { key: 'phone', fieldName: 'Phone Number', originalValue: cleanInput(user.phone), currentValue: phone.trim() },
        { key: 'github', fieldName: 'GitHub', originalValue: cleanInput(user.socials?.github), currentValue: github.trim() },
        { key: 'linkedin', fieldName: 'LinkedIn', originalValue: cleanInput(user.socials?.linkedin), currentValue: linkedin.trim() },
        { key: 'leetcode', fieldName: 'LeetCode', originalValue: cleanInput(user.socials?.leetcode), currentValue: leetcode.trim() },
        { key: 'instagram', fieldName: 'Instagram', originalValue: cleanInput(user.socials?.instagram), currentValue: instagram.trim() },
      ];

      return defs.filter((d) => d.currentValue !== d.originalValue && d.currentValue.length > 0);
    }, [
      user,
      name,
      gender,
      dob,
      age,
      bloodGroup,
      category,
      pob,
      personalEmail,
      phone,
      github,
      linkedin,
      leetcode,
      instagram,
    ]);

    if (!isOpen || !user) return null;

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (changedFields.length === 0) return;

      setIsSubmitting(true);
      setErrorMsg(null);
      try {
        const items = changedFields.map((cf) => ({
          student_usn: user.usn,
          student_name: user.name,
          field_name: cf.fieldName,
          old_value: cf.originalValue || 'NA',
          new_value: cf.currentValue,
          reason: reason.trim(),
        }));

        const res = await adminSheetService.submitChangeRequestsBatch(items);
        if (res.success) {
          activityService.trackItemOpen(
            'Profile',
            `Requested profile edit (${changedFields.map((f) => f.fieldName).join(', ')})`
          );
          onSubmitted(res.requests);
          onClose();
        } else {
          setErrorMsg(res.error || 'Could not submit edit request. Please try again.');
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unexpected error submitting edit request.');
      } finally {
        setIsSubmitting(false);
      }
    };

    const inputClass =
      'w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#161620] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#8048A8] focus:ring-2 focus:ring-[#8048A8]/20 transition-all';

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]" onClick={onClose}>
        <div
          className="w-full max-w-2xl h-[84dvh] sm:h-[650px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
                <Edit3 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-black text-base text-slate-900 dark:text-white truncate">
                  Edit Student Profile
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Changes are sent as a request for administrator approval before updating your record
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-colors cursor-pointer flex-shrink-0"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>

          {/* Info Banner */}
          <div className="p-2.5 px-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/25 border border-purple-200/80 dark:border-purple-800/40 text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-2 flex-shrink-0">
            <Info className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0" />
            <span>
              Institutional fields (<strong className="font-mono">{user.usn}</strong>, College Email, CGPA &amp; Semester) are locked. Edit any personal, contact, or social field below.
            </span>
          </div>

          {errorMsg && (
            <div className="p-2.5 px-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/40 text-xs text-rose-700 dark:text-rose-300 flex-shrink-0">
              {errorMsg}
            </div>
          )}

          {/* Scrollable Form */}
          <form id="edit-profile-form" onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 pr-1">
            {/* Personal & Demographic */}
            <div className="space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Personal &amp; Demographic Details
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Gender
                  </label>
                  <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputClass}>
                    <option value="">Select gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                    {gender && !['Male', 'Female', 'Other'].includes(gender) && (
                      <option value={gender}>{gender}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Date of Birth (DOB)
                  </label>
                  <input
                    type="text"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    placeholder="DD-MM-YYYY"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Age
                  </label>
                  <input
                    type="text"
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="e.g. 19"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Blood Group
                  </label>
                  <select value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} className={inputClass}>
                    <option value="">Select blood group</option>
                    {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                    {bloodGroup && !['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].includes(bloodGroup) && (
                      <option value={bloodGroup}>{bloodGroup}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Admission Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="e.g. Open, OBC, SC, ST"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Place of Birth / City
                  </label>
                  <input
                    type="text"
                    value={pob}
                    onChange={(e) => setPob(e.target.value)}
                    placeholder="e.g. Nagpur"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* Contact Details */}
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#1E1E28]">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Contact Details
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Personal Email
                  </label>
                  <input
                    type="email"
                    value={personalEmail}
                    onChange={(e) => setPersonalEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* Social & Developer Handles */}
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#1E1E28]">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Developer &amp; Social Profiles
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    GitHub URL / Username
                  </label>
                  <input
                    type="text"
                    value={github}
                    onChange={(e) => setGithub(e.target.value)}
                    placeholder="https://github.com/username"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    LinkedIn URL
                  </label>
                  <input
                    type="text"
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="https://linkedin.com/in/username"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    LeetCode URL
                  </label>
                  <input
                    type="text"
                    value={leetcode}
                    onChange={(e) => setLeetcode(e.target.value)}
                    placeholder="https://leetcode.com/u/username"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Instagram Handle / URL
                  </label>
                  <input
                    type="text"
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    placeholder="https://instagram.com/username"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* Reason */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#1E1E28]">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Reason / Note for Admin (optional)
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Updated mobile number or missing gender entry"
                className={`${inputClass} resize-none`}
              />
            </div>
          </form>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-[#222228] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 flex-shrink-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
              {changedFields.length > 0 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {changedFields.length} field{changedFields.length === 1 ? '' : 's'} edited:{' '}
                    {changedFields.map((f) => f.fieldName).join(', ')}
                  </span>
                </>
              ) : (
                <span>Modify any field above to enable submission</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E1E26] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-profile-form"
                disabled={isSubmitting || changedFields.length === 0}
                className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending Request...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit for Approval</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
