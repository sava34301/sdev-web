/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props {
  name?: string
  siteUrl?: string
  ideUrl?: string
  dialectsUrl?: string
  docsUrl?: string
}

const Email = ({
  name,
  siteUrl = 'https://web.sdev.codes',
  ideUrl = 'https://web.sdev.codes/ide',
  dialectsUrl = 'https://web.sdev.codes/dialects',
  docsUrl = 'https://web.sdev.codes/docs',
}: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>A redesigned SDEV website, a faster IDE, personal dialects, sdev:ai, and OCE — sign in and try it.</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={eyebrow}>SDEV UPDATE</Text>
        <Heading style={h1}>A new look for SDEV — and a bigger language inside.</Heading>
        <Text style={text}>
          {name ? `Hi ${name},` : 'Hi there,'}
        </Text>
        <Text style={text}>
          We redesigned the SDEV website from the ground up and shipped major upgrades to the language and online IDE.
          Sign in to explore the new experience and run your first program in seconds.
        </Text>

        <Section style={ctaWrap}>
          <Button style={button} href={ideUrl}>Sign in &amp; open the IDE</Button>
        </Section>

        <Hr style={hr} />

        <Text style={sectionTitle}>What's new on the website</Text>
        <Text style={text}>
          • <strong>Fresh design:</strong> A cleaner, sharper Graphite &amp; Blue interface with interactive examples right on the homepage.<br />
          • <strong>Much faster IDE:</strong> The browser editor now opens in seconds, with tools loading only when you need them.<br />
          • <strong>Updated Docs:</strong> New guides for <code style={inlineCode}>sdev:ai</code>, personal dialects, and the Ontological Causal Engine.
        </Text>

        <Text style={sectionTitle}>New language features</Text>
        <Text style={text}>
          • <strong>SDEV v2 (Prism):</strong> A self-hosted compiler with fast bytecode and native execution.<br />
          • <strong>Personal Dialects:</strong> Invent your own syntax in pure <code style={inlineCode}>.sdev</code> files and run it directly in the IDE or CLI.<br />
          • <strong>sdev:ai &amp; Code Understander:</strong> Write in <code style={inlineCode}>!#ai</code> shorthand or plain style and let SDEV turn your intent into working code.<br />
          • <strong>Ontological Causal Engine (OCE):</strong> Build causal worlds and learning simulations right in SDEV.
        </Text>

        <Section style={card}>
          <Text style={cardTitle}>Try it in the browser</Text>
          <Text style={code}>{`forge greeting be "Welcome back to SDEV"\nconjure greet(msg) :: speak(msg) ;;\ngreet(greeting)`}</Text>
        </Section>

        <Text style={text}>
          Explore <Link href={siteUrl} style={link}>the new homepage</Link>, build a custom syntax in{' '}
          <Link href={dialectsUrl} style={link}>Dialect Studio</Link>, or browse the{' '}
          <Link href={docsUrl} style={link}>documentation</Link>.
        </Text>

        <Text style={footer}>
          You're receiving this because you signed up for SDEV updates. Sign in anytime at{' '}
          <Link href={siteUrl} style={footerLink}>web.sdev.codes</Link>.
        </Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'SDEV has a new look — and major new language features',
  displayName: "What's new — redesign & language features",
  previewData: {
    name: 'Alex',
    siteUrl: 'https://web.sdev.codes',
    ideUrl: 'https://web.sdev.codes/ide',
    dialectsUrl: 'https://web.sdev.codes/dialects',
    docsUrl: 'https://web.sdev.codes/docs',
  },
} satisfies TemplateEntry

const main = {
  backgroundColor: '#ffffff',
  fontFamily: "'DM Sans', 'Space Grotesk', Arial, sans-serif",
}
const container = { padding: '28px 28px', maxWidth: '600px' }
const eyebrow = {
  fontSize: '12px',
  fontWeight: 'bold' as const,
  letterSpacing: '0.1em',
  color: '#3B82F6',
  margin: '0 0 10px',
}
const h1 = {
  fontFamily: "'Space Grotesk', Arial, sans-serif",
  fontSize: '26px',
  fontWeight: 'bold' as const,
  color: '#0B0D12',
  lineHeight: '1.25',
  margin: '0 0 18px',
}
const text = {
  fontSize: '15px',
  color: '#334155',
  lineHeight: '1.65',
  margin: '0 0 16px',
}
const sectionTitle = {
  fontFamily: "'Space Grotesk', Arial, sans-serif",
  fontSize: '16px',
  fontWeight: 'bold' as const,
  color: '#0B0D12',
  margin: '22px 0 10px',
}
const ctaWrap = { margin: '22px 0 8px' }
const button = {
  backgroundColor: '#3B82F6',
  color: '#ffffff',
  fontSize: '15px',
  borderRadius: '10px',
  fontWeight: 'bold' as const,
  padding: '13px 24px',
  textDecoration: 'none',
  display: 'inline-block',
}
const card = {
  backgroundColor: '#0B0D12',
  borderRadius: '10px',
  padding: '16px 18px',
  margin: '18px 0',
}
const cardTitle = {
  fontSize: '11px',
  color: '#94a3b8',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.08em',
  margin: '0 0 8px',
}
const code = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '13px',
  color: '#93C5FD',
  whiteSpace: 'pre-wrap' as const,
  margin: 0,
  lineHeight: '1.6',
}
const inlineCode = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '13px',
  backgroundColor: '#f1f5f9',
  color: '#0B0D12',
  padding: '1px 5px',
  borderRadius: '4px',
}
const link = { color: '#2563EB', textDecoration: 'underline' }
const hr = { borderColor: '#e2e8f0', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#94a3b8', margin: '28px 0 0', lineHeight: '1.5' }
const footerLink = { color: '#64748b', textDecoration: 'underline' }