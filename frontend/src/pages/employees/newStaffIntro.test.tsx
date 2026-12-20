import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NewStaffRecipientsInput } from './components/NewStaffIntroFields';
import { EMPTY_INTRO, splitRecipients, toggleRecipient, validateIntro } from './newStaffIntro';
import { Unit } from '@app-types/organization';

const units = [
  { id: 1, ten: 'Văn phòng', email: 'vp@baolong.vn' },
  { id: 2, ten: 'Phòng chưa có email', email: '' },
] as unknown as Unit[];

function Harness() {
  const [intro, setIntro] = useState({ ...EMPTY_INTRO, recipients: 'tsc@baolong.vn' });
  return <NewStaffRecipientsInput value={intro} onChange={setIntro} disabled={false} units={units} />;
}

describe('new staff introduction input', () => {
  it('splits, de-duplicates and toggles recipients', () => {
    expect(splitRecipients(' A@x.vn; b@x.vn ;a@x.vn;')).toEqual(['a@x.vn', 'b@x.vn']);
    expect(toggleRecipient('a@x.vn', 'b@x.vn')).toBe('a@x.vn; b@x.vn');
    expect(toggleRecipient('a@x.vn; b@x.vn', 'A@x.vn')).toBe('b@x.vn');
  });

  it('rejects addresses with a wrong format and a missing photo', () => {
    expect(validateIntro({ ...EMPTY_INTRO, recipients: 'abc@' })).toBe('employees.messages.newStaffRecipientInvalid');
    expect(validateIntro({ ...EMPTY_INTRO, recipients: 'a@x.vn' })).toBe('employees.messages.newStaffPhotoRequired');
  });

  it('allows typing and picking department emails', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Email nhận thư giới thiệu' });
    fireEvent.focus(input);

    expect(screen.queryByText('Phòng chưa có email')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Văn phòng/ }));
    expect(input).toHaveValue('tsc@baolong.vn; vp@baolong.vn');

    fireEvent.change(input, { target: { value: 'khac@baolong.vn' } });
    expect(input).toHaveValue('khac@baolong.vn');
  });
});
