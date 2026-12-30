import React, { useState } from 'react';
import type { Person, Medication, Document } from '../types';
import { ArrowLeft, Pill, Info, Plus, AlertTriangle, Stethoscope, Shield, Pencil, Eye, QrCode, FileText, Phone, Trash2, Download, Share2 } from 'lucide-react';

interface PersonDetailProps {
  person: Person;
  medications: Medication[];
  documents: Document[];
  onBack: () => void;
  onAddMedication: () => void;
  onEdit: () => void;
  onViewImage: (base64: string) => void;
  onEditMedication: (id: string) => void;
  onShowEmergencyInfo: () => void;
  onAddDocument: () => void;
  onDeleteDocument: (id: string) => void;
  onBackup: () => void;
  onShare: () => void;
}

const PhoneLink: React.FC<{ number: string }> = ({ number }) => (
  <a href={`tel:${number.replace(/[^\d+*#,;]/g, '')}`} className="text-accent mt-1 inline-flex items-center gap-2 py-1">
    <Phone className="w-4 h-4" /> {number}
  </a>
);

const DOCUMENT_LABELS: Record<Document['type'], string> = {
  Insurance: 'Insurance card',
  ID: 'ID',
  Other: 'Other document',
};

export const PersonDetail: React.FC<PersonDetailProps> = ({
  person, medications, documents, onBack, onAddMedication, onEdit, onViewImage, onEditMedication,
  onShowEmergencyInfo, onAddDocument, onDeleteDocument, onBackup, onShare,
}) => {
  const [activeTab, setActiveTab] = useState<'info' | 'meds' | 'docs'>('meds');

  return (
    <div className="flex flex-col h-dvh bg-primary">
      {/* Header */}
      <div className="p-4 bg-surface flex items-center justify-between shadow-md z-10 border-b border-borderColor">
        <div className="flex items-center gap-4 min-w-0">
          <button onClick={onBack} aria-label="Back" className="p-2 -ml-2 text-mutedText hover:text-mainText">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <h2 className="text-xl font-bold text-mainText truncate">{person.name}</h2>
        </div>
        <div className="flex shrink-0">
          <button
            onClick={onShare}
            className="p-2 text-accent hover:bg-surface-hover rounded-full transition-colors"
            aria-label="Share Record"
          >
            <Share2 className="w-5 h-5" />
          </button>
          <button
            onClick={onBackup}
            className="p-2 text-accent hover:bg-surface-hover rounded-full transition-colors"
            aria-label="Download Backup"
          >
            <Download className="w-5 h-5" />
          </button>
          <button
            onClick={onEdit}
            className="p-2 text-accent hover:bg-surface-hover rounded-full transition-colors"
            aria-label="Edit Profile"
          >
            <Pencil className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-borderColor bg-surface">
        {([['info', 'Info', Info], ['meds', 'Meds', Pill], ['docs', 'Docs', FileText]] as const).map(([tab, label, Icon]) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            aria-pressed={activeTab === tab}
            className={`flex-1 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
              activeTab === tab ? 'text-accent border-b-2 border-accent' : 'text-mutedText'
            }`}
          >
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {/* Emergency info. The QR code used to be pinned over the top-right of
          the page, where it sat on top of the header. It now lives behind this
          button, which spans the content width so it collides with nothing and
          stays reachable from either tab. */}
      <div className="px-4 pt-4">
        <button
          onClick={onShowEmergencyInfo}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-danger/40 bg-danger/10 text-mainText font-semibold hover:bg-danger/20 transition-colors"
        >
          <QrCode className="w-5 h-5" />
          <span>Emergency Info</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'info' ? (
          <div className="space-y-4 pb-10">
            <div className="grid grid-cols-2 gap-4">
               <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
                <span className="text-xs text-mutedText uppercase tracking-wider block mb-1">Date of Birth</span>
                <p className="text-mainText font-medium">{person.dob}</p>
              </div>
              <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
                <span className="text-xs text-mutedText uppercase tracking-wider block mb-1">Blood Type</span>
                <p className="text-mainText font-medium">{person.bloodType || "N/A"}</p>
              </div>
            </div>

            {(person.medicalConditions || person.allergies) && (
              <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
                 <div className="flex items-center gap-2 mb-3 text-accent">
                   <AlertTriangle className="w-5 h-5" />
                   <h3 className="font-bold">Medical Alert</h3>
                 </div>
                 
                 {person.allergies && (
                   <div className="mb-3">
                     <span className="text-xs text-mutedText uppercase tracking-wider block">Allergies</span>
                     <p className="text-mainText">{person.allergies}</p>
                   </div>
                 )}
                 
                 {person.medicalConditions && (
                   <div>
                     <span className="text-xs text-mutedText uppercase tracking-wider block">Conditions</span>
                     <p className="text-mainText">{person.medicalConditions}</p>
                   </div>
                 )}
              </div>
            )}

            {(person.emergencyContactName || person.emergencyContactPhone) && (
              <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
                <div className="flex items-center gap-2 mb-3 text-danger">
                  <Phone className="w-5 h-5" />
                  <h3 className="font-bold">Emergency Contact</h3>
                </div>
                <p className="text-mainText font-medium text-lg">{person.emergencyContactName}</p>
                {person.emergencyContactPhone && <PhoneLink number={person.emergencyContactPhone} />}
              </div>
            )}

            {(person.primaryPhysician || person.physicianContact) && (
              <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
                <div className="flex items-center gap-2 mb-3 text-emerald-500">
                   <Stethoscope className="w-5 h-5" />
                   <h3 className="font-bold">Primary Physician</h3>
                 </div>
                <p className="text-mainText font-medium text-lg">{person.primaryPhysician}</p>
                {person.physicianContact && (
                  <PhoneLink number={person.physicianContact} />
                )}
              </div>
            )}

            <div className="bg-surface p-4 rounded-lg border border-borderColor shadow-sm">
              <div className="flex items-center gap-2 mb-3 text-blue-500">
                  <Shield className="w-5 h-5" />
                  <h3 className="font-bold">Insurance</h3>
              </div>
              <span className="text-xs text-mutedText uppercase tracking-wider block">Provider</span>
              <p className="text-mainText font-medium mb-2">{person.insuranceProvider || "None"}</p>
              
              {person.policyNumber && (
                <>
                  <span className="text-xs text-mutedText uppercase tracking-wider block">Policy #</span>
                  <p className="text-mainText font-mono opacity-80">{person.policyNumber}</p>
                </>
              )}
            </div>
          </div>
        ) : activeTab === 'docs' ? (
          <div className="space-y-4 pb-24">
            {documents.length === 0 && (
              <p className="text-center py-8 text-mutedText">No documents saved. Add a photo of an insurance card or ID.</p>
            )}
            {documents.map((doc) => (
              <div key={doc.id} className="bg-surface p-4 rounded-lg border border-borderColor flex items-center gap-4 shadow-sm">
                {doc.frontPhotoData ? (
                  <button onClick={() => onViewImage(doc.frontPhotoData!)} aria-label={`View ${DOCUMENT_LABELS[doc.type]}`} className="shrink-0">
                    <img src={`data:image/jpeg;base64,${doc.frontPhotoData}`} alt="" className="w-24 h-16 object-cover rounded-lg border border-borderColor" />
                  </button>
                ) : (
                  <span className="w-24 h-16 rounded-lg bg-surface-hover flex items-center justify-center text-xs text-center text-mutedText shrink-0">{doc.frontPhotoId ? 'Photo unavailable' : 'No photo'}</span>
                )}
                <h3 className="flex-1 min-w-0 text-mainText font-bold">{DOCUMENT_LABELS[doc.type]}</h3>
                <button
                  onClick={() => onDeleteDocument(doc.id)}
                  aria-label={`Delete ${DOCUMENT_LABELS[doc.type]}`}
                  className="p-2 text-mutedText hover:text-danger rounded-full shrink-0"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4 pb-24">
            {medications.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-mutedText mb-4">No medications listed.</p>
                <button 
                  onClick={onAddMedication}
                  className="bg-accent/10 text-accent px-4 py-2 rounded-lg font-medium border border-accent/20 hover:bg-accent/20"
                >
                  Add Medication
                </button>
              </div>
            ) : (
              medications.map(med => (
                <div key={med.id} className="bg-surface p-4 rounded-lg border border-borderColor flex items-center gap-4 shadow-sm">
                  <div className="w-12 h-12 bg-surface-hover rounded-lg flex items-center justify-center shrink-0">
                    <Pill className="w-6 h-6 text-emerald-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-mainText font-bold break-words">{med.name}</h3>
                    <p className="text-accent text-sm break-words">{med.dosage}</p>
                    <p className="text-mutedText text-sm mt-1 break-words">{med.frequency}</p>
                    {med.labelPhotoId && <p className="text-mutedText text-xs mt-1">Label photo unavailable</p>}
                  </div>
                  
                  <div className="flex gap-2 shrink-0">
                    {med.labelPhotoData && (
                      <button 
                        onClick={() => onViewImage(med.labelPhotoData!)}
                        className="p-2 text-mutedText hover:text-accent hover:bg-surface-hover rounded-full transition-colors"
                        aria-label="View Label"
                      >
                        <Eye className="w-5 h-5" />
                      </button>
                    )}
                    <button 
                      onClick={() => onEditMedication(med.id)}
                      className="p-2 text-mutedText hover:text-accent hover:bg-surface-hover rounded-full transition-colors"
                      aria-label="Edit Medication"
                    >
                      <Pencil className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {activeTab !== 'info' && (
        <button
          onClick={activeTab === 'meds' ? onAddMedication : onAddDocument}
          className="fixed bottom-6 right-6 h-14 px-6 bg-accent hover:opacity-90 rounded-full flex items-center gap-2 shadow-lg shadow-sky-900/20 transition-transform active:scale-95 text-white font-semibold"
        >
          <Plus className="w-5 h-5" />
          <span>{activeTab === 'meds' ? 'Add Med' : 'Add Doc'}</span>
        </button>
      )}
    </div>
  );
};
