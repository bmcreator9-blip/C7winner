/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'C7 Casino'

interface OtpCodeProps {
  code?: string
}

const OtpCodeEmail = ({ code = '------' }: OtpCodeProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your {SITE_NAME} sign-in code: {code}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Your sign-in code</Heading>
        <Text style={text}>
          Enter this 6-digit code to continue. It expires in 10 minutes.
        </Text>
        <Section style={codeBox}>
          <Text style={codeText}>{code}</Text>
        </Section>
        <Text style={footer}>
          If you didn't request this, you can safely ignore this email.
        </Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: OtpCodeEmail,
  subject: (data: Record<string, any>) =>
    `Your ${SITE_NAME} code: ${data?.code ?? ''}`.trim(),
  displayName: 'Sign-in OTP code',
  previewData: { code: '482913' },
} satisfies TemplateEntry

const main = {
  backgroundColor: '#ffffff',
  fontFamily: "'DM Sans', Arial, sans-serif",
  padding: '24px',
}
const container = {
  maxWidth: '480px',
  margin: '0 auto',
  border: '1px solid #e2e8f0',
  borderRadius: '12px',
  padding: '32px',
  textAlign: 'center' as const,
}
const h1 = {
  fontSize: '22px',
  fontWeight: 700,
  color: '#0f172a',
  margin: '0 0 8px',
}
const text = {
  fontSize: '14px',
  color: '#475569',
  lineHeight: '1.5',
  margin: '0 0 24px',
}
const codeBox = {
  background: '#0f212e',
  borderRadius: '10px',
  padding: '18px 0',
  margin: '0 0 24px',
}
const codeText = {
  fontSize: '36px',
  letterSpacing: '10px',
  fontWeight: 700,
  color: '#22d3ee',
  fontFamily: "'Space Mono', monospace",
  margin: 0,
}
const footer = {
  fontSize: '12px',
  color: '#94a3b8',
  margin: '24px 0 0',
}
