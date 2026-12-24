import { Image, ImageProps } from 'expo-image'

interface FallbackImageProps extends Omit<ImageProps, 'source' | 'onError'> {
    targetImage: string
}

const Avatar: React.FC<FallbackImageProps> = ({ targetImage, ...rest }) => {
    return (
        <Image
            {...rest}
            source={{ uri: targetImage }}
            placeholder={require('@assets/user.png')}
            // Card images get a new file name (a fresh image id) whenever they change, so
            // keeping decoded avatars in memory is safe. Without it every chat bubble and list
            // row decoded the full-size card picture again on each render.
            cachePolicy="memory"
            recyclingKey={targetImage}
            placeholderContentFit="contain"
        />
    )
}

export default Avatar
