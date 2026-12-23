import { getDocumentAsync } from 'expo-document-picker'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import ThemedButton, { type ThemedButtonProps } from '@components/buttons/ThemedButton'
import Alert from '@components/views/Alert'
import { importLegacyDatabase, restoreBackup } from '@lib/backup/actions'

import BackupProgressModal, { type BackupActivity } from './BackupProgressModal'

type RestoreBackupButtonProps = Pick<
    ThemedButtonProps,
    'variant' | 'level' | 'viewStyle' | 'disabled' | 'labelStyle' | 'iconStyle'
>

const RestoreBackupButton = ({ disabled, ...props }: RestoreBackupButtonProps) => {
    const { t } = useTranslation()
    const [picking, setPicking] = useState(false)
    const [activity, setActivity] = useState<BackupActivity>()
    const showError = (error: unknown) =>
        Alert.alert({
            title: t('settings.backup.failed'),
            description: error instanceof Error ? error.message : String(error),
            buttons: [{ label: t('common.actions.close') }],
        })
    const restore = async (uri: string, legacy: boolean) => {
        setActivity({ stage: 'preparing' })
        try {
            const run = legacy ? importLegacyDatabase : restoreBackup
            await run(uri, (stage, progress) => setActivity({ stage, progress }))
        } catch (error) {
            showError(error)
        } finally {
            setActivity(undefined)
        }
    }
    const pick = async () => {
        setPicking(true)
        try {
            // Any file type, so an old "Export Database" .db file can be picked too.
            const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
            if (result.canceled) return
            const asset = result.assets[0]
            const isZip = /\.zip$/i.test(asset.name ?? '') || (asset.mimeType ?? '').includes('zip')
            const legacy = !isZip
            Alert.alert({
                title: legacy ? t('settings.backup.importLegacy') : t('settings.backup.restore'),
                description: legacy
                    ? t('settings.backup.importLegacyWarning')
                    : t('settings.backup.replaceWarning'),
                buttons: [
                    { label: t('common.actions.cancel') },
                    {
                        label: legacy
                            ? t('settings.backup.importLegacy')
                            : t('settings.backup.restore'),
                        type: 'warning',
                        onPress: () => restore(asset.uri, legacy),
                    },
                ],
            })
        } catch (error) {
            showError(error)
        } finally {
            setPicking(false)
        }
    }
    return (
        <>
            <ThemedButton
                {...props}
                label={t('settings.backup.restore')}
                iconName="import"
                disabled={disabled || picking || !!activity}
                onPress={pick}
            />
            <BackupProgressModal activity={activity} />
        </>
    )
}
export default RestoreBackupButton
