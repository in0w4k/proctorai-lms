import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, KeyRound, ScanFace, ShieldCheck, User as UserIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/context/useAuth'
import { apiRequest } from '@/lib/api'
import { getRoleLabel } from '@/lib/utils'
import type { User } from '@/types/api'
import { Badge, Card, CardHeader } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Input, Label } from '@/components/ui/Input'

export default function ProfilePage() {
  const { user, refreshUser } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)

  // Face ID enrollment state
  const [camActive, setCamActive] = useState(false)
  const [enrollingFace, setEnrollingFace] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  if (!user) return null

  const startCamera = async () => {
    try {
      const savedCam = localStorage.getItem('proctor_video_device_id')
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: savedCam ? { deviceId: { ideal: savedCam } } : true,
          audio: false,
        })
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      }
      streamRef.current = stream
      setCamActive(true)
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }
      }, 50)
    } catch {
      toast.error('Не удалось открыть веб-камеру для регистрации Face ID')
    }
  }

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCamActive(false)
  }

  const captureAndSaveFace = async () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) {
      toast.error('Камера ещё не готова')
      return
    }
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height)
    const imageBase64 = canvas.toDataURL('image/jpeg', 0.9)

    setEnrollingFace(true)
    try {
      await apiRequest<User>('/auth/me/face-reference', {
        method: 'POST',
        body: JSON.stringify({ image_base64: imageBase64 }),
      })
      await refreshUser()
      toast.success('Эталон Face ID (ArcFace) сохранён!')
      stopCamera()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось сохранить Face ID')
    } finally {
      setEnrollingFace(false)
    }
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 4) {
      toast.error('Новый пароль должен содержать минимум 4 символа')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('Пароли не совпадают')
      return
    }
    setSaving(true)
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      })
      toast.success('Пароль успешно обновлён')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось изменить пароль')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardHeader
          title="Личные данные"
          subtitle="Информация академической учётной записи"
        />
        <div className="p-6 grid sm:grid-cols-2 gap-5">
          <div className="flex items-center gap-3.5 sm:col-span-2 p-4 rounded-xl bg-slate-50 border border-slate-100">
            <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
              <UserIcon className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{user.full_name}</h2>
              <p className="text-xs text-slate-500 font-mono">@{user.username}</p>
            </div>
          </div>

          <div>
            <p className="text-xs text-slate-500">Роль в системе</p>
            <p className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              {getRoleLabel(user.role)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Email</p>
            <p className="text-sm font-medium text-slate-900 mt-1">{user.email || 'Не указан'}</p>
          </div>
          {user.role === 'student' && (
            <div>
              <p className="text-xs text-slate-500">Академическая группа</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                {user.group_name || 'Не назначена'}
              </p>
            </div>
          )}
        </div>
      </Card>

      {/* Face ID Enrollment */}
      <Card>
        <CardHeader
          title="Биометрия Face ID (InsightFace ArcFace)"
          subtitle="Используется для автоматической верификации личности на экзамене"
          action={
            user.has_face_reference ? (
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Зарегистрирован
              </Badge>
            ) : (
              <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                Не задан
              </Badge>
            )
          }
        />
        <div className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row items-start gap-5">
            {user.reference_photo_url && (
              <img
                src={user.reference_photo_url}
                alt="Эталон Face ID"
                className="w-28 h-28 rounded-xl object-cover border border-slate-200 shrink-0"
              />
            )}
            <div className="space-y-3 flex-1">
              <p className="text-xs text-slate-600 leading-relaxed">
                Сделайте чёткий снимок лица анфас при хорошем освещении. Сервер сохранит
                512-мерный вектор ArcFace для периодической сверки во время сдачи экзамена.
              </p>
              {!camActive ? (
                <Button type="button" variant="outline" onClick={() => void startCamera()}>
                  <ScanFace className="w-4 h-4" />
                  {user.has_face_reference ? 'Обновить фото Face ID' : 'Включить камеру и зарегистрировать Face ID'}
                </Button>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl overflow-hidden bg-slate-950 aspect-video max-w-sm border border-slate-200">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover transform -scale-x-100"
                    />
                  </div>
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      loading={enrollingFace}
                      onClick={() => void captureAndSaveFace()}
                    >
                      <Camera className="w-4 h-4" />
                      Сделать снимок и сохранить
                    </Button>
                    <Button type="button" variant="ghost" onClick={stopCamera}>
                      Отмена
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Смена пароля"
          subtitle="Используйте надёжный пароль длиной от 4 символов"
        />
        <form onSubmit={handlePasswordChange} className="p-6 space-y-4 max-w-md">
          <div>
            <Label htmlFor="cur-pass">Текущий пароль</Label>
            <Input
              id="cur-pass"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="new-pass">Новый пароль</Label>
            <Input
              id="new-pass"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="conf-pass">Повторите новый пароль</Label>
            <Input
              id="conf-pass"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
          <Button type="submit" loading={saving}>
            <KeyRound className="w-4 h-4" />
            Обновить пароль
          </Button>
        </form>
      </Card>
    </div>
  )
}
