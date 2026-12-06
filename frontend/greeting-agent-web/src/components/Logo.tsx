import { Box } from '@mui/material';

/** App logo: a chat bubble holding a voice waveform, with a small spark. */
export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <Box component="img" src="/favicon.svg" alt="WhatsApp Greeting Agent"
      sx={{ width: size, height: size, display: 'block', borderRadius: `${size * 0.23}px` }} />
  );
}
