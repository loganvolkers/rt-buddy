import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ActionTile, Body, Busy, Button, Card, Chip, Disclosure, Field, Grid, Heading, Meter, Notice, Row, Screen, StampBadge, Title, useColors } from './ui';

function Gallery() {
  const c = useColors();
  return (
    <SafeAreaProvider>
      <Screen>
        <Title>Components</Title>
        <Heading>Buttons</Heading>
        <Button label="Primary action" onPress={() => {}} />
        <Button kind="secondary" label="Secondary action" onPress={() => {}} />
        <Button kind="quiet" label="Quiet action" onPress={() => {}} />
        <Button kind="danger" glyph="🗑️" label="Remove from case" onPress={() => {}} />
        <Button label="Disabled action" onPress={() => {}} disabled />
        <Heading>Picture tiles and rows</Heading>
        <Grid>
          <ActionTile glyph="📷" label="Photo" name="Take a photo" onPress={() => {}} />
          <ActionTile glyph="📝" label="Note" name="Write a note" onPress={() => {}} />
        </Grid>
        <Row glyph="🖼️" title="Import from gallery" subtitle="Photos, screenshots or videos" onPress={() => {}} />
        <Row external glyph="🤝" title="Free help from TRAC" onPress={() => {}} />
        <Heading>Fields</Heading>
        <Field label="Title" help="Becomes part of the file name." value="Living room carpet stain" onChangeText={() => {}} />
        <Field label="What it shows" value="" placeholder="Describe what someone will see or hear." multiline onChangeText={() => {}} />
        <Heading>Timestamp status</Heading>
        <View style={{ gap: 4 }}>
          <StampBadge status="unstamped" />
          <StampBadge status="pending" />
          <StampBadge status="confirmed" />
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Chip tone="warning">✏️ Add why it matters</Chip>
          <Chip>📷 Photo</Chip>
        </View>
        <Meter parts={[{ value: 2, color: c.ok }, { value: 1, color: c.warn }, { value: 1, color: 'transparent' }]} />
        <Heading>Notices</Heading>
        <Notice>Package ready. Save it to a USB drive or your files.</Notice>
        <Notice tone="success">Saved.</Notice>
        <Notice tone="warning">Item 2 has not been timestamped yet.</Notice>
        <Notice tone="error" action={{ label: 'Open item 3', onPress: () => {} }}>
          Item 3 needs a description of what it shows.
        </Notice>
        <Disclosure label="Technical details">
          <Body muted small>SHA-256 fingerprint: 45d632d6…</Body>
        </Disclosure>
        <Card>
          <Body>#1 · Call with landlord</Body>
          <Body muted>Note · 64 B</Body>
          <StampBadge status="confirmed" />
        </Card>
        <Busy label="Working…" />
      </Screen>
    </SafeAreaProvider>
  );
}

const meta: Meta<typeof Gallery> = { title: 'Components/Gallery', component: Gallery };
export default meta;
export const AllComponents: StoryObj<typeof Gallery> = {};
