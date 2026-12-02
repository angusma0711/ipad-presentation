import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, runTransaction, serverTimestamp, writeBatch } from 'firebase/firestore';
import { database } from './firebase';

export const jianpuId = 'p5-jianpu-rpg';
export const jianpuTitle = '小五 · 古譜尋聲 RPG';
const roomPattern = /^[a-f0-9]{20}$/;
const ticketPattern = /^[a-f0-9]{40}$/;

function newTicket() {
    return Array.from(crypto.getRandomValues(new Uint8Array(20)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function jianpuRoomFor(ticket: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ticket));
    return Array.from(new Uint8Array(digest).slice(0, 10), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function createJianpuSession() {
    const db = await database();
    const teacherTicket = newTicket();
    const screenTicket = newTicket();
    const room = await jianpuRoomFor(screenTicket);
    const batch = writeBatch(db);
    batch.set(doc(db, 'jianpuRooms', room), {
        owner: getAuth().currentUser!.uid,
        page: 0, phase: 'read', scene: 'map', spot: 0,
        playing: false, ended: false, revision: 0,
        created: serverTimestamp(), updated: serverTimestamp(),
    });
    batch.set(doc(db, 'jianpuTeacherLinks', teacherTicket), { room, screenTicket });
    await batch.commit();
    // Keep the projection link available when the creator opens the teacher page on this device.
    try { localStorage.setItem('jianpu-screen-' + room, screenTicket); } catch {}
    return { room, teacherTicket, screenTicket };
}

export async function joinJianpuTeacher(room: string, ticket: string) {
    const db = await database();
    const uid = getAuth().currentUser!.uid;
    const grant = doc(db, 'jianpuRooms', room, 'controller', 'ipad');
    if (!ticket) return (await getDocFromServer(grant)).data()?.uid === uid;
    if (!roomPattern.test(room) || !ticketPattern.test(ticket)) return false;

    // The creator can click the teacher link without consuming the iPad pairing.
    const classroom = await getDocFromServer(doc(db, 'jianpuRooms', room));
    if (!classroom.exists()) return false;
    const link = (await getDocFromServer(doc(db, 'jianpuTeacherLinks', ticket))).data();
    if (link?.room !== room || !ticketPattern.test(link.screenTicket)) return false;
    if (classroom.data().owner !== uid) {
        await runTransaction(db, async tx => {
            const current = await tx.get(grant);
            if (current.exists()) {
                if (current.data().uid !== uid) throw Error('教師 QR code 已在另一個裝置使用。');
            } else {
                tx.set(grant, { uid, ticket });
            }
        });
    }
    try { localStorage.setItem('jianpu-screen-' + room, link.screenTicket); } catch {}
    return true;
}
