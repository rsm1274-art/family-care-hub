import React from 'react';
import { TextField } from './Field';

/**
 * Shown as plain text on purpose: a mistyped password would make the file
 * impossible to open, and the user has to write it down or read it to someone.
 */
export const PasswordField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}> = ({ label, value, onChange, placeholder }) => (
  <TextField
    label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    autoCapitalize="none"
    autoCorrect="off"
    spellCheck={false}
    placeholder={placeholder}
    required
  />
);
